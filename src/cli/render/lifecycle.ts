// install / uninstall / update 的文字输出。
import type { Client } from '../../sdk/index.js';
import { err, log } from './io.js';

type InstallResult = Awaited<ReturnType<Client['registry']['install']>>;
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
        const key = `${s.name}@${s.version}`;
        if (s.state === 'new') log(`已入库 ${key}（${s.files} 个文件）`);
        else log(result.recorded.includes(key) ? `${key} 已存在，跳过；来源记录改为本次来源` : `${key} 已存在，跳过`);
      }
      scriptNotice(result.skills.filter((s) => s.state === 'new'));
      if (result.installed.length > 0) log('订阅到场景后才会出现在 Agent 的视图里: skills add <名>');
  }
}

type UninstallResult = ReturnType<Client['registry']['uninstall']>;
type UninstallPlan = Extract<UninstallResult, { status: 'preview' }>;

function subscriberLine(s: UninstallPlan['subscribers'][number]): string {
  const where = s.scope === 'global' ? `${s.agent} 的全局场景 ${s.scene}` : `当前项目的场景 ${s.scene}`;
  return `  ${where}（${s.configFile}）${s.implicit ? '  [订阅列表为空，宽松模式下选中全部技能]' : ''}`;
}

export function renderUninstall(result: UninstallResult): void {
  switch (result.status) {
    case 'not-found':
      err(`注册表里没有 ${result.name}${result.version ? `@${result.version}` : ''}（${result.registry}）。`);
      if (result.versions.length > 0) err(`已有版本: ${result.versions.join(', ')}`);
      return;
    case 'need-version':
      log(`${result.name} 有多个版本，未执行。请点名版本: skills uninstall ${result.name}@<版本>`);
      result.versions.forEach((v) => log(`  ${result.name}@${v}`));
      return;
    case 'ambiguous':
      err(`${result.name}@${result.version} 对应多个目录，未执行。请先手动整理：`);
      result.dirs.forEach((d) => err(`  ${d}`));
      return;
    case 'subscribed':
      err(`${result.name}@${result.version} 仍被订阅，未卸载：`);
      result.subscribers.forEach((s) => err(subscriberLine(s)));
      err('确认要卸载请加 --force；或先取消订阅: skills remove <名> [--scene <场景>]');
      return;
    case 'failed':
      err(`卸载失败，注册表与视图未改动: ${result.message}`);
      return;
    case 'preview':
      log(`将卸载 ${result.name}@${result.version}`);
      log(`  目录: ${result.dir}`);
      log(`  备份到: ${result.backup}`);
      log('订阅它的场景:');
      if (result.subscribers.length === 0) log('  (无)');
      result.subscribers.forEach((s) => log(subscriberLine(s)));
      log('指向它的视图链接（执行时先备份视图，再只删除链接本身）:');
      if (result.links.length === 0) log('  (无)');
      result.links.forEach((l) => log(`  ${l.path}`));
      if (result.copies.length > 0) {
        log('视图里的同名副本（不会改动）:');
        result.copies.forEach((c) => log(`  ${c.path}`));
      }
      log('注意: 其他项目的 .skills.toml 无法检查。');
      if (result.subscribers.length > 0) log('仍被订阅：执行时需加 --force。');
      log('预览模式（未改动）。确认无误后执行 --apply。');
      return;
    case 'ok':
      log(`已卸载 ${result.name}@${result.version}`);
      log(`  备份: ${result.backup}`);
      result.links.forEach((l) => log(`  已删除视图链接 ${l.path}`));
      result.viewBackups.forEach((b) => log(`  视图备份: ${b}`));
      result.copies.forEach((c) => log(`  视图里的副本未改动: ${c.path}`));
      result.warnings.forEach((w) => log(`  ⚠️ ${w}`));
      if (result.subscribers.length > 0) {
        log('  以下场景仍订阅着它，下次 sync 会报告找不到:');
        result.subscribers.forEach((s) => log(`  ${subscriberLine(s)}`));
      }
  }
}

type UpdateResult = Awaited<ReturnType<Client['registry']['update']>>;
type UpdateEntry = Extract<UpdateResult, { status: 'checked' }>['entries'][number];

function updateLine(e: UpdateEntry): string {
  const what: Record<UpdateEntry['state'], string> = {
    changed: '有更新（同版本内容变化）',
    'new-version': `有新版本 ${e.newVersion}`,
    unchanged: '无变化',
    unreachable: `来源不可达: ${e.reason}`,
    'no-source': '来源未记录，请重新 install',
    zip: 'ZIP 来源请重新 install',
  };
  const from = e.kind === 'github' ? `  [github:${e.location}${e.subpath ? `/${e.subpath}` : ''}${e.ref ? `@${e.ref}` : ''}]` : e.kind === 'local' ? `  [${e.location}]` : '';
  return `  ${e.name}@${e.version}  ${what[e.state]}${from}`;
}

function updateEntries(entries: UpdateEntry[]): void {
  if (entries.length === 0) log('  (注册表里没有技能)');
  for (const e of entries) {
    log(updateLine(e));
    if (e.scripts && e.scripts.length > 0) log(`      可执行脚本: ${e.scripts.join(', ')}`);
  }
  if (entries.some((e) => e.scripts && e.scripts.length > 0)) log('⚠️ 含可执行脚本：这些内容会被 Agent 读取或执行，请确认来源可信。');
}

export function renderUpdate(result: UpdateResult): void {
  switch (result.status) {
    case 'need-name':
      err('update --apply 需要点名，一次只更新一个技能: skills update <名> --apply');
      return;
    case 'not-found':
      err(`注册表里没有 ${result.name}（${result.registry}）。`);
      return;
    case 'checked':
      log(`注册表: ${result.registry}`);
      updateEntries(result.entries);
      log('检查完成（未改动）。系统不会自动更新；执行更新: skills update <名> --apply');
      return;
    case 'failed':
      err(`更新失败，已回到更新前的状态: ${result.message}`);
      return;
    case 'ok':
      log(`注册表: ${result.registry}`);
      updateEntries(result.entries.filter((e) => e.state !== 'changed' && e.state !== 'new-version'));
      for (const a of result.applied) {
        if (a.action === 'replaced') log(`  已更新 ${a.name}@${a.version}（旧内容备份到 ${a.backup}）`);
        else log(`  已入库新版本 ${a.name}@${a.version}（旧版本保留）`);
      }
  }
}
