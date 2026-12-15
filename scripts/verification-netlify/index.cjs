const { execFileSync } = require('node:child_process');
const { readFile, writeFile } = require('node:fs/promises');
const { join } = require('node:path');

module.exports = {
  async onPostBuild({ constants, netlifyConfig, utils }) {
    const env = {
      ...process.env,
      CHARACGEN_FUNCTIONS_SRC: constants.FUNCTIONS_SRC,
      CHARACGEN_FUNCTIONS_DIST: constants.FUNCTIONS_DIST,
      CHARACGEN_EDGE_DIST: constants.EDGE_FUNCTIONS_DIST,
      CHARACGEN_PUBLISH_DIR: constants.PUBLISH_DIR,
      CHARACGEN_PREVIEW_HEADERS: JSON.stringify(
        netlifyConfig.headers.find(({ for: chemin }) => chemin === '/*').values,
      ),
    };

    await utils.run.command('npm run test:archives', { env });
    await utils.run.command('npm run test:browser', { env });
    const revision = process.env.GITHUB_SHA || process.env.COMMIT_REF;
    if (revision) {
      const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
      if (head !== revision) utils.build.failBuild(`Révision du build inattendue : ${head} (${revision} attendue)`);
      console.log(`Artefact vérifié pour la révision ${revision}`);
    }
    // La CLI ignore un manifeste vieux de deux minutes. Le dater après les
    // contrôles évite qu'un scénario Playwright lent fasse refaire les ZIP.
    const cheminManifeste = join(constants.FUNCTIONS_DIST, 'manifest.json');
    const manifeste = JSON.parse(await readFile(cheminManifeste, 'utf8'));
    manifeste.timestamp = Date.now();
    await writeFile(cheminManifeste, JSON.stringify(manifeste));
  },
};
