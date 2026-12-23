const fs = require('fs');
const os = require('os');
const path = require('path');
const { Contract, Networks, StrKey, xdr } = require('@stellar/stellar-sdk');
const DeploymentUtil = require('../../src/utils/deployment.util');

jest.mock('../../src/config/stellar', () => ({
  network: 'testnet',
  passphrase: 'Test SDF Network ; September 2015',
  rpc: { getNetwork: jest.fn(), getLedgerEntries: jest.fn() },
}));

const stellar = require('../../src/config/stellar');
const service = require('../../src/services/deployment.service');

// Generated deterministic addresses are only fixtures; no chain interaction is claimed.
const contractId = StrKey.encodeContract(Buffer.alloc(32, 1));
const secondId = StrKey.encodeContract(Buffer.alloc(32, 2));
const artifact = () => ({
  network: 'Testnet',
  timestamp: 1700000000,
  admin_address: 'fixture-admin',
  contracts: {
    one: { Deployed: { address: contractId, wasm_hash: 'fixture' } },
    two: { Initialized: { address: secondId, wasm_hash: 'fixture' } },
  },
});

const instanceResult = (key) => {
  const data = key.contractData();
  return {
    key,
    val: xdr.LedgerEntryData.contractData(
      new xdr.ContractDataEntry({
        ext: new xdr.ExtensionPoint(0),
        contract: data.contract(),
        key: data.key(),
        durability: data.durability(),
        val: xdr.ScVal.scvContractInstance(
          new xdr.ScContractInstance({
            executable: xdr.ContractExecutable.contractExecutableStellarAsset(),
            storage: null,
          })
        ),
      })
    ),
  };
};

describe('issue #1831 deployment network sync', () => {
  let directory;
  let fixture;
  let getPath;

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'stellarcade-deployment-'));
    fixture = path.join(directory, 'testnet_deployments.json');
    fs.writeFileSync(fixture, JSON.stringify(artifact()));
    getPath = jest.spyOn(DeploymentUtil, 'getDeploymentPath').mockReturnValue(fixture);

    service.networkProfile = 'Testnet';
    stellar.network = 'testnet';
    stellar.passphrase = Networks.TESTNET;
    stellar.rpc.getNetwork.mockReset().mockResolvedValue({ passphrase: Networks.TESTNET });
    stellar.rpc.getLedgerEntries.mockReset().mockImplementation(async (...keys) => ({
      entries: keys.map(instanceResult),
      latestLedger: 123,
    }));
  });

  afterEach(() => {
    getPath.mockRestore();
    if (fs.existsSync(fixture)) fs.unlinkSync(fixture);
    fs.rmdirSync(directory);
  });

  test('reports synced only when artifact, config, live RPC and all contract instances match', async () => {
    await expect(service.validateNetworkSync()).resolves.toEqual({
      synced: true,
      profile: 'Testnet',
      timestamp: 1700000000,
      authorizedAdmin: 'fixture-admin',
    });
    expect(stellar.rpc.getNetwork).toHaveBeenCalledTimes(1);
    expect(stellar.rpc.getLedgerEntries).toHaveBeenCalledWith(
      new Contract(contractId).getFootprint(),
      new Contract(secondId).getFootprint()
    );
  });

  test('does not claim sync when RPC reports the wrong network passphrase', async () => {
    stellar.rpc.getNetwork.mockResolvedValue({ passphrase: Networks.PUBLIC });
    await expect(service.validateNetworkSync()).resolves.toMatchObject({
      synced: false,
      code: 'NETWORK_IDENTITY_MISMATCH',
    });
    expect(stellar.rpc.getLedgerEntries).not.toHaveBeenCalled();
  });

  test('does not claim sync when configured passphrase contradicts profile', async () => {
    stellar.passphrase = Networks.PUBLIC;
    await expect(service.validateNetworkSync()).resolves.toMatchObject({
      synced: false,
      code: 'NETWORK_IDENTITY_MISMATCH',
    });
    expect(stellar.rpc.getNetwork).not.toHaveBeenCalled();
  });

  test('requires RPC identity and does not expose upstream error details', async () => {
    stellar.rpc.getNetwork.mockRejectedValue(new Error('secret transport credentials'));
    const result = await service.validateNetworkSync();
    expect(result).toMatchObject({ synced: false, code: 'NETWORK_VERIFICATION_UNAVAILABLE' });
    expect(JSON.stringify(result)).not.toContain('secret transport credentials');
    expect(stellar.rpc.getLedgerEntries).not.toHaveBeenCalled();

    stellar.rpc.getNetwork.mockResolvedValue({});
    await expect(service.validateNetworkSync()).resolves.toMatchObject({
      synced: false,
      code: 'NETWORK_VERIFICATION_UNAVAILABLE',
    });
  });

  test('rejects a locally valid stale artifact from another network', async () => {
    fs.writeFileSync(fixture, JSON.stringify({ ...artifact(), network: 'Mainnet' }));
    await expect(service.validateNetworkSync()).resolves.toMatchObject({
      synced: false,
      code: 'NETWORK_IDENTITY_MISMATCH',
    });
    expect(stellar.rpc.getNetwork).not.toHaveBeenCalled();
  });

  test('rejects a same-network stale artifact with a missing contract instance', async () => {
    stellar.rpc.getLedgerEntries.mockResolvedValue({
      entries: [instanceResult(new Contract(contractId).getFootprint())],
      latestLedger: 123,
    });
    await expect(service.validateNetworkSync()).resolves.toMatchObject({
      synced: false,
      code: 'DEPLOYMENT_ARTIFACT_STALE',
    });
  });

  test('cannot claim sync if contract ledger verification is unavailable', async () => {
    stellar.rpc.getLedgerEntries.mockRejectedValue(new Error('unreachable'));
    await expect(service.validateNetworkSync()).resolves.toMatchObject({
      synced: false,
      code: 'CONTRACT_VERIFICATION_UNAVAILABLE',
    });
  });

  test.each([
    [{ timestamp: 0 }, 'DEPLOYMENT_ARTIFACT_INVALID'],
    [{ network: undefined }, 'NETWORK_IDENTITY_UNKNOWN'],
    [{ contracts: {} }, 'DEPLOYMENT_ARTIFACT_INVALID'],
    [
      { contracts: { one: { Deployed: { address: 'not-a-contract' } } } },
      'DEPLOYMENT_ARTIFACT_INVALID',
    ],
  ])('fails closed for invalid or missing artifact metadata', async (overrides, code) => {
    fs.writeFileSync(fixture, JSON.stringify({ ...artifact(), ...overrides }));
    await expect(service.validateNetworkSync()).resolves.toMatchObject({ synced: false, code });
    expect(stellar.rpc.getNetwork).not.toHaveBeenCalled();
  });

  test('Dev is not a unique network identity and cannot report synced', async () => {
    service.networkProfile = 'Dev';
    fs.writeFileSync(fixture, JSON.stringify({ ...artifact(), network: 'Dev' }));
    await expect(service.validateNetworkSync()).resolves.toMatchObject({
      synced: false,
      code: 'NETWORK_IDENTITY_UNKNOWN',
    });
  });

  test('fails closed for a missing artifact', async () => {
    fs.unlinkSync(fixture);
    await expect(service.validateNetworkSync()).resolves.toMatchObject({
      synced: false,
      code: 'DEPLOYMENT_ARTIFACT_UNAVAILABLE',
    });
  });
});
