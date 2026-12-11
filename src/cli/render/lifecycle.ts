// install / uninstall / update 的文字输出。
import type { Client } from '../../sdk/index.js';
import { err, log } from './io.js';

type InstallResult = ReturnType<Client['registry']['install']>;
type InstallSkill = Extract<InstallResult, { status: 'preview' }>['skills'][number];

const KIND: Record<string, string> = { local: '本地目录', zip: 'ZIP', github: 'GitHub', import: '导入' };
const STATE: Record<InstallSkill['state'], string> = {
  new: '(待入库)',
  exists: '(已存在，跳过)',
  conflict: '(冲突)',
  duplicate: '(来源内重复)',
};

function skillLines(skills: InstallSkill[]): void {
  for (const s of skills) {
    log(`  ${STATE[s.state]} ${s.name}@${s.version}  ${s.files} 个文件${s.subpath ? `  [${s.subpath}]` : ''}`);
    if (s.scripts.length > 0) log(`      可执行脚本: ${s.scripts.join(', ')}`);
  }
}

function scriptNotice(skills: InstallSkill[]): void {
  if (skills.some((s) => s.scripts.length > 0)) log('⚠️ 含可执行脚本：这些内容会被 Agent 读取或执行，请确认来源可信。');
}

function conflictLines(skills: InstallSkill[], out: (line: string) => void): void {
  for (const s of skills) {
    if (s.state === 'conflict') {
      out(`${s.name}@${s.version} 已存在且内容不同，install 不覆盖已有版本。如需替换请用: skills update ${s.name}`);
    } else if (s.state === 'duplicate') {
      out(`${s.name}@${s.version} 在来源里出现多次（${s.subpath}），请整理来源后重试。`);
    }
  }
}

export function renderInstall(result: InstallResult): void {
  if (result.status === 'source-error') {
    err(result.reason);
    return;
  }
  const head = (): void => {
    log(`来源: ${result.source}（${KIND[result.kind]}）`);
    log(`注册表目标: ${result.registry}`);
  };
  switch (result.status) {
    case 'invalid':
      err('来源里的技能未通过校验，未安装：');
      result.problems.forEach((p) => err(`  ${p.subpath || '(根目录)'}: ${p.reason}`));
      return;
    case 'not-in-source':
      err(`来源里没有技能: ${result.missing.join(', ')}。可选: ${result.available.join(', ') || '(无)'}`);
      return;
    case 'need-selection':
      head();
      log(`来源含 ${result.skills.length + result.problems.length} 个技能，未执行。请用 --skill <名>（可重复）点名，或用 --all 安装全部：`);
      skillLines(result.skills);
      result.problems.forEach((p) => log(`  (不合法) ${p.subpath}: ${p.reason}`));
      scriptNotice(result.skills);
      return;
    case 'conflict':
      err('未安装：');
      conflictLines(result.skills, (l) => err(`  ${l}`));
      return;
    case 'failed':
      err(`安装失败，注册表已回到命令前的状态: ${result.message}`);
      return;
    case 'preview':
      head();
      log(`将入库 ${result.skills.filter((s) => s.state === 'new').length} 个技能：`);
      skillLines(result.skills);
      conflictLines(result.skills, (l) => log(`  ⚠️ ${l}`));
      scriptNotice(result.skills);
      log('预览模式（未改动）。确认无误后执行 --apply。');
      return;
    case 'ok':
      head();
      for (const s of result.skills) {
        log(s.state === 'new' ? `已入库 ${s.name}@${s.version}（${s.files} 个文件）` : `${s.name}@${s.version} 已存在，跳过`);
      }
      scriptNotice(result.skills.filter((s) => s.state === 'new'));
      if (result.installed.length > 0) log('订阅到场景后才会出现在 Agent 的视图里: skills add <名>');
  }
}
