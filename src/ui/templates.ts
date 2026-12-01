import { normalizePath } from 'obsidian';
import type RewordPlugin from '../main';
import { readTemplates } from '../core/templates';
import type { WritingTemplate } from '../core/templates';

export async function readVaultTemplates(plugin: RewordPlugin): Promise<WritingTemplate[]> {
	const adapter = plugin.app.vault.adapter;
	const directory = plugin.manifest.dir ?? `${plugin.app.vault.configDir}/plugins/${plugin.manifest.id}`;
	const path = normalizePath(`${directory}/custom.json`);
	return await adapter.exists(path) ? readTemplates(await adapter.read(path)) : [];
}
