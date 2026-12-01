# Fuzzy Fortnight

An Obsidian panel for rewording academic writing without leaving your note. Everything runs on your device.

## The panel

The panel is titled **Fuzzy Fortnight** and opens in the right sidebar.

**Academic proofread.** Select this for spelling, grammar, punctuation, and obvious repetition fixes. It shows one preview for review.

**Paraphrase.** Type or paste text into the panel, or select text in a note and press **Use selection**. Press **Paraphrase** to see **Option 1**, **Option 2**, and **Option 3** together. Wider panels show them in columns. The offline rules favor grammar and punctuation corrections, repetition removal, and sentence restructuring while protecting citations, quotations, dates, and uncertainty markers. Clear text may appear unchanged. Option 3 can match Option 2 when the rules find no safe additional structural edits.

The previews highlight grammar and punctuation in blue, wording in yellow, and sentence structure in purple. Open **Tracked changes** for red deletions and green insertions. Each option also shows confidence. **Accept** and **Reject** update the preview. **Apply to note** writes the option into the captured selection, or inserts pasted text at the current note cursor when no text is selected. **Restore original** restores the preview or the applied wording. If the note has changed at the captured range, the panel asks you to select the text again before writing. Open an option’s **Review controls** to accept, reject, restore, or request **Another version** of that option.

**Phrasebank.** Open Phrasebank above the writing area. **Introduction templates** contains the essay starters grouped by purpose. The category menu also includes the bundled academic phrases, any saved templates, and locally imported sections. Select **Insert template** to use a template verbatim, or **Use as paraphrase input** to review it separately.

Select **Import phrasebank (.docx)** to add your full Word phrasebank. The plugin preserves the sections and topics and keeps the imported text in your vault. If you imported it in an earlier version, it is already available in the category menu.

Paraphrase considers the synonym bank when a supported word is repeated in different contexts within a paragraph. It checks local grammar and usage, preserves established terminology, and keeps clear wording when it finds no safe improvement. Academic proofread applies targeted corrections, including articles, agreement, parallel lists, and punctuation. When more than one noun could be a pronoun’s antecedent, the panel can flag the reference for review. Saved templates are read from `custom.json`.

The browser accepts a `templates` array of entries with `category`, `title`, and `text`, or a `templates` object keyed by category. An entry can use `name` for its title and `content` for its body. A categorized file can use this format.

```json
{
  "templates": {
    "Reflection": [
      {
        "title": "Opening",
        "text": "## Reflection\n\nDescribe the situation in your own words.\n"
      }
    ]
  }
}
```

Keep your own `custom.json` and `data.json` when updating the plugin. Fuzzy Fortnight reads `custom.json` and leaves its contents intact. Reopen the panel after changing the file.

## Placement

The panel opens in the right sidebar by default. Use the toggle at the top of the panel, or **Settings → Fuzzy Fortnight → Panel placement**, to move it to a bottom split instead. The choice is remembered across restarts.

## Commands

- **Fuzzy Fortnight: Open panel**
- **Fuzzy Fortnight: Paraphrase selection**
- **Fuzzy Fortnight: Academic proofread selection**

## Privacy

Fuzzy Fortnight works fully offline. It makes no network requests, collects no telemetry, and sends nothing anywhere. Imported documents stay in the plugin's data file on your device.

## Installation

Download the Obsidian ZIP from the latest GitHub release and move its `reword` folder into `<your vault>/.obsidian/plugins/`. Reopen Obsidian and enable **Fuzzy Fortnight** under **Settings → Community plugins**. The folder stays named `reword` so an existing installation can keep its `custom.json` and `data.json`.

## Development tests

Run `npm ci`, `npm test`, `npm run lint`, and `npm run build`. The unit suite runs locally in Node.

The desktop smoke test requires a disposable vault and a separate Obsidian instance with its debugging port bound to loopback. Install the production build in that vault and add a note named `Smoke test.md` and a file at the vault root named `.reword-smoke-fixture` containing `Disposable Reword test vault` followed by a new line. In the plugin folder, add a test `custom.json` with the category `Reflection`, title `Reflective opener`, and a body containing `Although I felt nervous, I asked for help.`. Run `node tests/obsidian-smoke.mjs /path/to/disposable-vault 9337` with Node 24. The integration test disables networking in the Obsidian window, edits the test note, and verifies that template actions leave `custom.json` intact.
