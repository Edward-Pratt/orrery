// Fabric packs (docs/notes/fabric-astral.md): a pack zip's loader and Minecraft version from its Fabric API jar, and
// Create: Astral's start script, whose `while [ true ]` loop the install's loop edit takes out.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detect } from '../../src/packs/library-entries.ts';
import { LOOP } from '../../src/packs/packs.ts';

test('a Fabric pack is known by Fabric API in mods/, its launcher a plain server.jar', () => {
  const astral = ['server.jar', 'startmc.sh', 'mods/', 'mods/create-fabric-0.5.0i.jar', 'mods/fabric-api-0.77.0+1.18.2.jar', 'config/ftbbackups2.json'];
  assert.deepEqual(detect(astral, ''), { mc: '1.18.2', loader: 'fabric' });
  assert.deepEqual(detect(astral.map((e) => `Create-Astral-Server/${e}`), 'Create-Astral-Server'), { mc: '1.18.2', loader: 'fabric' });
  assert.deepEqual(detect(['server.jar', 'mods/fabric-api-0.77.0.jar'], ''), { mc: '', loader: '' }); // no Minecraft version in the name
  assert.deepEqual(detect(['forge-1.7.10-10.13.4.1614-1.7.10-universal.jar', 'mods/x.jar'], ''), { mc: '1.7.10', loader: 'forge' });
});

test("Create: Astral's startmc.sh loses its restart loop and keeps its java line", () => {
  const java = '    java -Xms6G -Xmx6G -XX:+UseG1GC -jar server.jar --nogui';
  const script = [
    '#!/bin/bash',
    'while [ true ]; do',
    '    echo "Starting server..."',
    java,
    '    for i in 3 2 1; do',
    `        printf 'Server restarting in %s... (press CTRL-C to exit)\\n' "\${i}"`,
    '        sleep 1',
    '    done',
    'done',
    '',
  ].join('\n');
  assert.equal(script.replace(new RegExp(LOOP, 'gm'), '$1'), `#!/bin/bash\n${java}\n`);
  for (const head of ['while true; do', 'while :; do', 'while [true]; do']) {
    assert.ok(new RegExp(LOOP, 'm').test(`${head}\n  java -jar x.jar\ndone\n`), head);
  }
});
