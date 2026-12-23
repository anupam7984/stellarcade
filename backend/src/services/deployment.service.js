const { Contract, Networks, StrKey } = require('@stellar/stellar-sdk');
const stellar = require('../config/stellar');
const DeploymentUtil = require('../utils/deployment.util');

const LEDGER_KEY_BATCH_SIZE = 50;

// The deployment output's Dev enum does not identify one specific RPC network.
const networkPassphraseFor = (profile) => {
  if (typeof profile !== 'string') return null;
  switch (profile.toLowerCase()) {
    case 'test':
    case 'testnet':
      return Networks.TESTNET;
    case 'main':
    case 'mainnet':
    case 'public':
      return Networks.PUBLIC;
    case 'future':
    case 'futurenet':
      return Networks.FUTURENET;
    case 'sandbox':
      return Networks.SANDBOX;
    case 'standalone':
      return Networks.STANDALONE;
    default:
      return null;
  }
};

const failed = (code, error) => ({ synced: false, code, error });

class DeploymentService {
  constructor(networkProfile = 'Dev') {
    this.networkProfile = networkProfile;
  }

  /**
   * Retrieves all verified contract addresses for the current active profile.
   * Useful for API metadata endpoints broadcasting the deployed system state to clients.
   */
  getContractRegistry() {
    try {
      const deployMap = DeploymentUtil.loadDeploymentMap(this.networkProfile);
      return deployMap.contracts;
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`Failed to load contract registry for ${this.networkProfile}:`, err.message);
      return {};
    }
  }

  /**
   * Fetches the underlying mapped address for a specific contract to initialize transactions.
   */
  resolveAddress(contractAlias) {
    try {
      return DeploymentUtil.getContractAddress(contractAlias, this.networkProfile);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(`Error resolving address for contract '${contractAlias}':`, err.message);
      throw new Error(`Contract ${contractAlias} is not properly deployed or initialized`);
    }
  }

  /**
   * Verify the configured profile, artifact and live RPC agree on network identity;
   * also require each recorded contract instance to exist on that network.
   */
  async validateNetworkSync() {
    let deployMap;
    try {
      deployMap = DeploymentUtil.loadDeploymentMap(this.networkProfile);
    } catch (_err) {
      return failed('DEPLOYMENT_ARTIFACT_UNAVAILABLE', 'Deployment metadata could not be loaded');
    }

    const profilePassphrase = networkPassphraseFor(this.networkProfile);
    const artifactPassphrase = networkPassphraseFor(deployMap.network);
    const configuredPassphrase = networkPassphraseFor(stellar.network);
    if (!profilePassphrase || !artifactPassphrase || !configuredPassphrase) {
      return failed('NETWORK_IDENTITY_UNKNOWN', 'Profile or artifact network identity is unknown');
    }
    if (
      profilePassphrase !== artifactPassphrase ||
      profilePassphrase !== configuredPassphrase ||
      stellar.passphrase !== profilePassphrase
    ) {
      return failed('NETWORK_IDENTITY_MISMATCH', 'Profile, artifact and configured network differ');
    }
    if (!Number.isSafeInteger(deployMap.timestamp) || deployMap.timestamp <= 0) {
      return failed('DEPLOYMENT_ARTIFACT_INVALID', 'Deployment timestamp is missing or invalid');
    }
    if (
      !deployMap.contracts ||
      typeof deployMap.contracts !== 'object' ||
      Array.isArray(deployMap.contracts)
    ) {
      return failed('DEPLOYMENT_ARTIFACT_INVALID', 'Deployment contract registry is invalid');
    }
    const addresses = Object.values(deployMap.contracts);
    if (
      !addresses.length ||
      addresses.some((id) => typeof id !== 'string' || !StrKey.isValidContract(id))
    ) {
      return failed(
        'DEPLOYMENT_ARTIFACT_INVALID',
        'Deployment has no contracts or an invalid contract ID'
      );
    }

    let liveNetwork;
    try {
      liveNetwork = await stellar.rpc.getNetwork();
    } catch (_err) {
      return failed(
        'NETWORK_VERIFICATION_UNAVAILABLE',
        'RPC network identity could not be verified'
      );
    }
    if (typeof liveNetwork?.passphrase !== 'string' || !liveNetwork.passphrase) {
      return failed('NETWORK_VERIFICATION_UNAVAILABLE', 'RPC did not report a network identity');
    }
    if (liveNetwork.passphrase !== profilePassphrase) {
      return failed('NETWORK_IDENTITY_MISMATCH', 'RPC network differs from the deployment network');
    }

    // Testnet resets and stale deployment maps can retain the correct passphrase
    // but point to contract IDs no longer present. Verify instance keys in bounded batches.
    const keys = [...new Set(addresses)].map((id) => new Contract(id).getFootprint());
    try {
      for (let offset = 0; offset < keys.length; offset += LEDGER_KEY_BATCH_SIZE) {
        const batch = keys.slice(offset, offset + LEDGER_KEY_BATCH_SIZE);
        const response = await stellar.rpc.getLedgerEntries(...batch);
        if (!Array.isArray(response?.entries)) {
          return failed(
            'CONTRACT_VERIFICATION_UNAVAILABLE',
            'RPC did not return contract ledger entries'
          );
        }
        const present = new Set(
          response.entries
            .filter((entry) => entry?.key && entry.val?.switch().name === 'contractData')
            .map((entry) => entry.key.toXDR('base64'))
        );
        if (batch.some((key) => !present.has(key.toXDR('base64')))) {
          return failed(
            'DEPLOYMENT_ARTIFACT_STALE',
            'A deployment contract instance is missing from the network'
          );
        }
      }
    } catch (_err) {
      return failed(
        'CONTRACT_VERIFICATION_UNAVAILABLE',
        'Contract instances could not be verified'
      );
    }

    return {
      synced: true,
      profile: deployMap.network,
      timestamp: deployMap.timestamp,
      authorizedAdmin: deployMap.adminAddress,
    };
  }

  /**
   * Performs a comprehensive dry-run validation of the deployment environment and artifacts.
   */
  async performDryRun() {
    try {
      return DeploymentUtil.generateValidationReport();
    } catch (err) {
      return {
        success: false,
        error: err.message,
        timestamp: new Date().toISOString(),
      };
    }
  }
}

module.exports = new DeploymentService(process.env.NETWORK_PROFILE || 'Dev');
