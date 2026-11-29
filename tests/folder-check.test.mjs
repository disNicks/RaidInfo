import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readdir,access} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {inspectFolder,checkGameFolders} from '../integration/folder-check.mjs';
import {GameSync} from '../integration/game-sync.mjs';
import {folderCheckHtml} from '../public/folder-check-ui.mjs';

test('existing empty screenshot folder is found without creating any screenshots',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'raidinfo-folders-')),screens=path.join(root,'Screenshots'),logs=path.join(root,'Logs');await mkdir(screens);await mkdir(logs);
  const report=await checkGameFolders({logRoots:[logs],screenshots:screens});assert.equal(report.ready,true);assert.equal(report.screenshots.state,'found');assert.equal(report.screenshots.files,0);assert.equal(report.screenshots.readable,true);assert.deepEqual(await readdir(screens),[]);assert.match(folderCheckHtml(report),/Скриншотов пока нет — это нормально/);assert.match(folderCheckHtml(report),/Папки EFT найдены/);
});
test('missing folders are distinguished from empty ones and are never created by a check',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'raidinfo-missing-')),screens=path.join(root,'Screenshots');const report=await checkGameFolders({logRoots:[],screenshots:screens});assert.equal(report.ready,false);assert.equal(report.screenshots.state,'missing');assert.equal(report.screenshots.exists,false);await assert.rejects(access(screens),{code:'ENOENT'});assert.match(folderCheckHtml(report),/Не найдена/);
  const file=path.join(root,'file');await writeFile(file,'test');assert.equal((await inspectFolder(file,'screenshots')).state,'not-directory');
});
test('quest logs and PNG files are counted without returning file contents',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'raidinfo-inputs-')),logs=path.join(root,'Logs'),session=path.join(logs,'log_2026.11.04_01-00-00'),screens=path.join(root,'Screenshots');await mkdir(session,{recursive:true});await mkdir(screens);await writeFile(path.join(session,'push-notifications_000.log'),'PRIVATE_QUEST_NOTIFICATION');await writeFile(path.join(session,'application_000.log'),'PRIVATE_ACCOUNT');await writeFile(path.join(screens,'one.PNG'),'private image');await writeFile(path.join(screens,'ignored.txt'),'private text');
  const report=await checkGameFolders({logRoots:[logs],screenshots:screens});assert.equal(report.logs[0].sessions,1);assert.equal(report.logs[0].files,2);assert.equal(report.logs[0].questLogs,1);assert.equal(report.logs[0].questLogReadable,true);assert.equal(report.screenshots.files,1);assert.equal(JSON.stringify(report).includes('PRIVATE'),false);assert.equal(JSON.stringify(report).includes('private image'),false);
});
test('button check rediscovers a folder created after application startup',async()=>{
  const root=await mkdtemp(path.join(os.tmpdir(),'raidinfo-discover-')),logs=path.join(root,'Logs'),screens=path.join(root,'Screenshots'),sync=new GameSync({root,logRoots:[logs],screenshots:screens});
  const missing=await sync.checkFolders();assert.equal(missing.ready,false);assert.equal(missing.logs[0].state,'missing');await mkdir(logs);await mkdir(screens);const found=await sync.checkFolders();assert.equal(found.ready,true);assert.equal(sync.status.logRoot,logs);assert.equal(sync.autoShot.directory,screens);assert.equal(found.screenshots.files,0);
});
