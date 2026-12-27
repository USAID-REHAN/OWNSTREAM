import assert from 'node:assert/strict';
import { it } from 'node:test';
import { AGENT_FOLDER, isAgentFolder } from '../src';

it('accepts only the one folder of the agent', () => {
  for (const good of [AGENT_FOLDER, 'D:\\OWNSTREAM-LINKWORK\\', 'd:\\ownstream-linkwork']) assert.equal(isAgentFolder(good), true, good);
  for (const bad of [
    '',
    'D:\\',
    'D:\\OWNSTREAM',
    'D:\\OWNSTREAM-LINKWORK2',
    'D:\\OWNSTREAM-LINKWORK\\sub',
    'D:\\OWNSTREAM-LINKWORK\\..',
    'D:\\OWNSTREAM-LINKWORK\\\\',
    'D:\\OWNSTREAM-LINKWORK.',
    'D:\\OWNSTREAM-LINKWORK ',
    'C:\\OWNSTREAM-LINKWORK',
    'D:/OWNSTREAM-LINKWORK',
    'OWNSTREAM-LINKWORK',
    '\\\\server\\OWNSTREAM-LINKWORK',
  ]) assert.equal(isAgentFolder(bad), false, bad);
});
