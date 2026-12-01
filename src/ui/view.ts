import {
	Editor,
	EditorPosition,
	ItemView,
	MarkdownView,
	Notice,
	WorkspaceLeaf,
} from 'obsidian';
import type RewordPlugin from '../main';
import { SYNONYM_BANK } from '../data';
import { checkApplyTarget, resolveTarget } from '../core/target';
import type { LiveTarget } from '../core/target';
import { reviseText } from '../core/revision';
import type { RevisionLevel, RevisionOption } from '../core/revision';
import { renderRevisionReview } from './revision-review';
import type { RevisionReview } from './revision-review';
import { buildPhrasebank } from './phrasebank';

export const VIEW_TYPE = 'reword-panel';
export type LeadAction = 'paraphrase' | 'proofread';

interface CapturedTarget {
	editor: Editor;
	from: EditorPosition;
	to: EditorPosition;
	text: string;
	/** Path of the file the editor showed at capture time, if known. */
	filePath: string | null;
}

interface PanelRevision extends RevisionReview {
	target: CapturedTarget | null;
}

export class RewordView extends ItemView {
	plugin: RewordPlugin;
	private target: CapturedTarget | null = null;
	private revision: PanelRevision | null = null;
	private draftText: string | null = null;
	private revisionInputEl!: HTMLTextAreaElement;
	private phrasebankEl!: HTMLDetailsElement;
	private statusEl!: HTMLDivElement;
	private workingBoxEl!: HTMLDivElement;
	private paraphraseResultsEl!: HTMLDivElement;

	constructor(leaf: WorkspaceLeaf, plugin: RewordPlugin) {
		super(leaf);
		this.plugin = plugin;
	}

	getViewType(): string {
		return VIEW_TYPE;
	}

	getDisplayText(): string {
		return this.plugin?.manifest.name ?? 'Fuzzy Fortnight';
	}

	getIcon(): string {
		return 'replace';
	}

	async onOpen(): Promise<void> {
		const container = this.containerEl.children[1];
		if (!(container instanceof HTMLElement)) return;
		container.empty();
		container.addClass('reword-panel');
		this.buildHeader(container);
		this.phrasebankEl = buildPhrasebank(container, this.plugin, (text) => this.insertReference(text), (text) => {
			this.phrasebankEl.open = false;
			this.setDraft(text);
			this.revisionInputEl.focus();
		});
		this.buildParaphraseSection(container);
		this.registerCaptureListeners();
		this.renderWorkingBox();
	}

	// ---- layout -----------------------------------------------------------

	private buildHeader(container: HTMLElement): void {
		const header = container.createDiv({ cls: 'reword-header' });
		header.createSpan({ text: this.getDisplayText(), cls: 'reword-title' });
		const toggle = header.createEl('button', {
			text:
				this.plugin.data.placement === 'right'
					? 'Move to bottom'
					: 'Move to side',
			cls: 'reword-toggle-button',
		});
		toggle.addEventListener('click', () => {
			void this.plugin.setPlacement(
				this.plugin.data.placement === 'right' ? 'bottom' : 'right',
			);
		});
		this.statusEl = container.createDiv({ cls: 'reword-status' });
	}

	private buildParaphraseSection(container: HTMLElement): void {
		const section = container.createDiv({ cls: 'reword-section' });
		this.workingBoxEl = section.createDiv({ cls: 'reword-working-box' });

		const captureRow = section.createDiv({ cls: 'reword-button-row' });
		const useSelection = captureRow.createEl('button', {
			text: 'Use selection',
			cls: 'reword-quiet-button',
		});
		useSelection.addEventListener('click', () => this.useSelection());

		const actionRow = section.createDiv({ cls: 'reword-button-row reword-writing-actions' });
		const proofread = actionRow.createEl('button', {
			text: 'Academic proofread',
			cls: 'reword-writing-action',
		});
		proofread.addEventListener('click', () => this.runLeadAction('proofread'));
		const paraphrase = actionRow.createEl('button', {
			text: 'Paraphrase',
			cls: 'reword-writing-action mod-cta',
		});
		paraphrase.addEventListener('click', () =>
			this.runLeadAction('paraphrase'),
		);
		this.paraphraseResultsEl = section.createDiv({
			cls: 'reword-results',
		});
	}

	// ---- editor target capture ---------------------------------------------
	//
	// The capture cache alone is not enough: once the panel holds focus,
	// the editor is no longer the active view and a cache built from
	// "the active view" reads nothing. So every action first re-reads
	// the editors live, scanning all open markdown views for a current
	// selection, and the cache only fills the gap when no editor can be
	// read at all.

	private scanLiveTarget(): LiveTarget<CapturedTarget> {
		const views: MarkdownView[] = [];
		const active = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (active) views.push(active);
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			if (
				leaf.view instanceof MarkdownView &&
				!views.includes(leaf.view)
			) {
				views.push(leaf.view);
			}
		}
		if (views.length === 0) return { kind: 'unavailable' };
		for (const view of views) {
			const text = view.editor.getSelection();
			if (text) {
				return {
					kind: 'found',
					target: {
						editor: view.editor,
						from: view.editor.getCursor('from'),
						to: view.editor.getCursor('to'),
						text,
						filePath: view.file?.path ?? null,
					},
				};
			}
		}
		return { kind: 'empty' };
	}

	private registerCaptureListeners(): void {
		const capture = (event?: Event) => {
			if (event?.target instanceof Node && this.containerEl.contains(event.target)) return;
			const live = this.scanLiveTarget();
			if (live.kind === 'found') {
				this.target = live.target;
				if (!this.revision && this.draftText === null) this.renderWorkingBox();
			} else if (live.kind === 'empty') {
				// A confirmed deselection: the held target is stale.
				this.target = null;
				if (!this.revision && this.draftText === null) this.renderWorkingBox();
			}
		};
		this.registerDomEvent(activeDocument, 'mouseup', capture);
		this.registerDomEvent(activeDocument, 'keyup', capture);
		this.registerEvent(
			this.app.workspace.on('active-leaf-change', () => capture()),
		);
	}

	private filePathForEditor(editor: Editor): string | null {
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			if (
				leaf.view instanceof MarkdownView &&
				leaf.view.editor === editor
			) {
				return leaf.view.file?.path ?? null;
			}
		}
		return null;
	}

	private setStatus(text: string): void {
		this.statusEl.setText(text);
	}

	/** Run a lead action. An editor passed by a command wins; otherwise
	 * the live editors are re-read at click time, never just the cache. */
	runLeadAction(kind: LeadAction, editor?: Editor): void {
		if (editor) {
			const text = editor.getSelection();
			if (!text) {
				new Notice('Select some text first, then run the command.');
				return;
			}
			this.target = {
				editor,
				from: editor.getCursor('from'),
				to: editor.getCursor('to'),
				text,
				filePath: this.filePathForEditor(editor),
			};
			this.resetInput();
		} else if (this.draftText === null && !this.revision) {
			this.target = resolveTarget(this.scanLiveTarget(), this.target);
		}
		this.runRevision(kind === 'proofread');
	}

	private useSelection(): void {
		const live = this.scanLiveTarget();
		if (live.kind !== 'found') {
			this.setStatus('Open a note and select the text you want to use.');
			return;
		}
		this.target = live.target;
		this.resetInput();
		this.setStatus('Selection captured.');
	}

	private resetInput(): void {
		this.draftText = null;
		this.revision = null;
		this.paraphraseResultsEl.empty();
		this.renderWorkingBox();
	}

	private setDraft(text: string): void {
		this.resetInput();
		this.draftText = text;
		this.revisionInputEl.value = text;
		this.setStatus('Text loaded. Select Paraphrase to review three options.');
	}

	private runRevision(proofread: boolean): void {
		const prior = this.revision;
		if (prior?.applied) {
			this.setStatus('Use the applied option’s Restore original button, or load new text to start another review.');
			return;
		}
		const text = this.draftText ?? prior?.original ?? this.target?.text ?? '';
		const target = prior?.target ?? (this.draftText === null && this.target?.text === text ? this.target : null);
		if (!text.trim()) {
			this.setStatus('Type or paste some text, or use a selection from your note.');
			return;
		}
		const options = reviseText(text, SYNONYM_BANK);
		this.revision = { original: text, options: proofread ? options.slice(0, 1) : options, target, versions: {}, decisions: {}, proofread };
		this.renderWorkingBox();
		this.renderReview();
		this.paraphraseResultsEl.firstElementChild?.scrollIntoView({ block: 'start' });
		this.setStatus('');
	}

	private anotherVersion(level: RevisionLevel): void {
		const review = this.revision;
		if (!review || review.proofread) {
			this.setStatus('Paraphrase some text first.');
			return;
		}
		if (review.applied === level) {
			this.setStatus('Restore the original wording before requesting another version of this option.');
			return;
		}
		const version = (review.versions[level] ?? 0) + 1;
		const alternate = reviseText(review.original, SYNONYM_BANK, undefined, {
			...review.versions, [level]: version,
		}).find((option) => option.level === level);
		if (!alternate || alternate.text === review.options.find((option) => option.level === level)?.text) {
			this.setStatus('No other safe version was found for this option.');
			return;
		}
		review.versions[level] = version;
		delete review.decisions[level];
		review.options = review.options.map((option) => option.level === level ? alternate : option);
		this.renderReview();
		const index = review.options.findIndex((option) => option.level === level);
		this.paraphraseResultsEl.querySelectorAll<HTMLElement>('.reword-result-card h5')[index]?.focus();
		this.setStatus(`Another version of Option ${index + 1} is ready.`);
	}

	private renderReview(): void {
		const review = this.revision;
		if (!review) return;
		renderRevisionReview(
			this.paraphraseResultsEl, review,
			(option) => this.applyRevision(review, option),
			() => this.restoreRevision(review),
			(level) => this.anotherVersion(level),
			(message) => this.setStatus(message),
		);
	}

	private renderWorkingBox(): void {
		const box = this.workingBoxEl;
		if (this.revisionInputEl?.parentElement !== box) {
			box.empty();
			this.revisionInputEl = box.createEl('textarea', {
				cls: 'reword-revision-input',
				attr: { rows: '5', placeholder: 'Type or paste text, or use a note selection', 'aria-label': 'Text to paraphrase' },
			});
			this.revisionInputEl.addEventListener('input', () => {
				this.draftText = this.revisionInputEl.value;
				this.revision = null;
				this.paraphraseResultsEl.empty();
			});
		}
		const text = this.revision?.original ?? this.draftText ?? this.target?.text ?? '';
		if (this.revisionInputEl.value !== text) this.revisionInputEl.value = text;
	}

	// ---- apply safety -----------------------------------------------------------

	/**
	 * A captured target is only written over when the editor still shows
	 * the same file and the captured range still holds the captured
	 * text. On any mismatch nothing is written and the panel says so.
	 */
	private verifyTarget(target: CapturedTarget): boolean {
		let currentRangeText: string | null = null;
		try {
			currentRangeText = target.editor.getRange(
				target.from,
				target.to,
			);
		} catch {
			currentRangeText = null;
		}
		const check = checkApplyTarget({
			capturedFilePath: target.filePath,
			currentFilePath: this.filePathForEditor(target.editor),
			capturedText: target.text,
			currentRangeText: currentRangeText ?? '',
		});
		if (check.ok) return true;
		this.setStatus(
			check.reason === 'file-changed'
				? 'That note has changed since the text was captured. Select the text again and retry. Nothing was written.'
				: 'That text has changed since it was captured. Select it again and retry. Nothing was written.',
		);
		return false;
	}

	private getNoteView(): MarkdownView | null {
		const workspace = this.app.workspace;
		const recent = workspace.getMostRecentLeaf()?.view;
		const active = workspace.getActiveViewOfType(MarkdownView);
		if (active) return active;
		if (recent instanceof MarkdownView) return recent;
		const leaves = workspace.getLeavesOfType('markdown');
		const only = leaves.length === 1 ? leaves[0]?.view : null;
		return only instanceof MarkdownView ? only : null;
	}

	private insertReference(text: string): void {
		const note = this.getNoteView();
		if (!note?.file || note.getMode() !== 'source') {
			this.setStatus('Open a note in editing mode before inserting text.');
			return;
		}
		note.editor.replaceSelection(text);
		note.editor.focus();
		this.setStatus('Inserted into note.');
	}

	private replaceCapturedText(target: CapturedTarget, text: string): CapturedTarget {
		const { editor, from, to } = target;
		const start = editor.posToOffset(from);
		editor.replaceRange(text, from, to);
		const end = editor.offsetToPos(start + text.length);
		editor.setSelection(from, end);
		return { ...target, from, to: end, text: editor.getRange(from, end) };
	}

	private applyRevision(review: PanelRevision, option: RevisionOption): void {
		let target = review.target;
		if (!target) {
			const note = this.getNoteView();
			if (!note?.file || note.getMode() !== 'source' || note.editor.getSelection()) {
				this.setStatus('Place the cursor in a note with no text selected before inserting this result.');
				return;
			}
			const cursor = note.editor.getCursor();
			target = { editor: note.editor, from: cursor, to: cursor, text: '', filePath: note.file.path };
		} else if (!this.verifyTarget(target)) {
			return;
		}
		review.target = this.replaceCapturedText(target, option.text);
		this.target = review.target;
		review.applied = option.level;
		review.decisions[option.level] = 'accepted';
		this.renderReview();
		target.editor.focus();
		this.setStatus('Revision applied.');
	}

	private restoreRevision(review: PanelRevision): boolean {
		if (!review.applied || !review.target || !this.verifyTarget(review.target)) return false;
		const level = review.applied;
		review.target = this.replaceCapturedText(review.target, review.original);
		this.target = review.target;
		delete review.applied;
		review.decisions[level] = 'rejected';
		this.renderReview();
		this.setStatus('Original wording restored in the note.');
		return true;
	}

}
