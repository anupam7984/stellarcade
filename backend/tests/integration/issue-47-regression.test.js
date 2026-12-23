const fs = require('fs');
const path = require('path');
const DeploymentUtil = require('../../src/utils/deployment.util');

const workspaceRoot = path.resolve(__dirname, '../../..');
const fixtureName = `issue-47-fixture-${process.pid}`;
const fixtureFile = `${fixtureName.replace(/-/g, '_')}.wasm`;

function createFixture(directory) {
  const createdDirectories = [];
  let candidate = directory;
  while (candidate.startsWith(workspaceRoot + path.sep) && !fs.existsSync(candidate)) {
    createdDirectories.push(candidate);
    candidate = path.dirname(candidate);
  }
  fs.mkdirSync(directory, { recursive: true });
  const filePath = path.join(directory, fixtureFile);
  fs.writeFileSync(filePath, 'fixture');

  return () => {
    fs.rmSync(filePath, { force: true });
    for (const currentDirectory of createdDirectories) {
      try {
        fs.rmdirSync(currentDirectory);
      } catch (error) {
        if (error.code === 'ENOTEMPTY') break;
        if (error.code !== 'ENOENT') throw error;
      }
    }
  };
}

describe('deployment artifact target regression', () => {
  test('finds artifacts from the contracts workspace from multiple CWDs', () => {
    const artifactDir = path.join(workspaceRoot, 'contracts/target/wasm32v1-none/release');
    const cleanup = createFixture(artifactDir);
    const originalCwd = process.cwd();

    try {
      process.chdir(workspaceRoot);
      const fromWorkspaceRoot = DeploymentUtil.checkArtifacts([fixtureName]);
      process.chdir(path.join(workspaceRoot, 'backend'));
      const fromBackend = DeploymentUtil.checkArtifacts([fixtureName]);

      expect(fromWorkspaceRoot.allExist).toBe(true);
      expect(fromBackend).toEqual(fromWorkspaceRoot);
      expect(fromBackend.artifacts[fixtureName]).toEqual({
        exists: true,
        path: path.join(artifactDir, fixtureFile),
        status: 'present',
      });
    } finally {
      process.chdir(originalCwd);
      cleanup();
    }
  });

  test('rejects an artifact that exists only under the legacy target', () => {
    const legacyArtifactDir = path.join(workspaceRoot, 'target/wasm32-unknown-unknown/release');
    const cleanup = createFixture(legacyArtifactDir);

    try {
      const result = DeploymentUtil.checkArtifacts([fixtureName]);

      expect(result.allExist).toBe(false);
      expect(result.artifacts[fixtureName]).toEqual({
        exists: false,
        path: path.join(workspaceRoot, 'contracts/target/wasm32v1-none/release', fixtureFile),
        status: 'wrong_target',
        wrongTargetPath: path.join(legacyArtifactDir, fixtureFile),
      });
    } finally {
      cleanup();
    }
  });

  test('maps default aliases to actual Cargo package output names', () => {
    const expectedFiles = [
      'stellarcade_prize_pool.wasm',
      'stellarcade_random_generator.wasm',
      'stellarcade_coin_flip.wasm',
    ];
    const correctTarget = path.join(workspaceRoot, 'contracts/target/wasm32v1-none/release');
    const existsSync = jest
      .spyOn(fs, 'existsSync')
      .mockImplementation((filePath) =>
        expectedFiles.some((fileName) => filePath === path.join(correctTarget, fileName))
      );

    try {
      const result = DeploymentUtil.checkArtifacts();

      expect(result.allExist).toBe(true);
      expect(
        Object.values(result.artifacts).map(({ path: artifactPath }) => path.basename(artifactPath))
      ).toEqual(expectedFiles);
    } finally {
      existsSync.mockRestore();
    }
  });

  test('distinguishes missing artifacts and rejects invalid inputs', () => {
    const missingName = `${fixtureName}-missing`;

    expect(DeploymentUtil.checkArtifacts([missingName]).artifacts[missingName].status).toBe(
      'missing'
    );
    expect(() => DeploymentUtil.checkArtifacts(null)).toThrow(TypeError);
    expect(() => DeploymentUtil.checkArtifacts([])).toThrow(RangeError);
    expect(() => DeploymentUtil.checkArtifacts(Array(1))).toThrow(TypeError);
    expect(() => DeploymentUtil.checkArtifacts(['../outside'])).toThrow(TypeError);
  });
});
