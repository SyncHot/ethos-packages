#!/usr/bin/env python3
"""Static + node-logic checks for the #55 editor UX gaps: Save As, the status-bar
indent picker and multi-cursor selection (Ctrl+D / Ctrl+Shift+L)."""
import os
import re
import shutil
import subprocess
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FRONTEND = os.path.join(ROOT, "frontend")
# #218 (P3-04c) split the editor frontend into app.js + tabs.js + find.js.
# Static anchors are asserted against all modules concatenated so they keep
# working no matter which module holds a given function (#222 added
# chat.js / chat-settings.js; #223 added scm.js / scm-git.js /
# editor-status.js).
FRONTEND_MODULES = ("app.js", "tabs.js", "find.js", "terminal.js",
                      "shell-menus.js", "shell-palette.js", "chat.js",
                      "chat-settings.js", "scm.js", "scm-git.js",
                      "editor-status.js", "project-shell.js", "side-views.js")


def _read_app():
    parts = []
    for name in FRONTEND_MODULES:
        with open(os.path.join(FRONTEND, name), encoding="utf-8") as handle:
            parts.append(handle.read())
    return "\n".join(parts)


def _body(source, name):
    # Functions live either at column 0 (app.js) or indented inside the
    # createTabsModule/createFindModule factories (#218); the closing brace
    # sits at the same indentation as the declaration (backreference \1).
    match = re.search(rf"^([ \t]*)(?:async )?function {name}\(.*?^\1\}}", source, re.MULTILINE | re.DOTALL)
    if match is None:
        raise AssertionError(f"{name} not found in the frontend modules")
    return match.group(0)


class SaveAsWiringTests(unittest.TestCase):
    def setUp(self):
        self.source = _read_app()

    def test_file_menu_has_save_as_with_the_keyboard_hint(self):
        self.assertIn("label: 'Save As…'", self.source)
        self.assertIn("'Ctrl+Shift+S'", self.source)
        self.assertIn("_saveAsActive(ctx)", self.source)

    def test_editor_binds_ctrl_shift_s_to_save_as(self):
        # CM5 extraKeys match the event-built name exactly: Ctrl+Shift+S is
        # "Shift-Ctrl-S" (modifiers concatenate Alt, Ctrl, Cmd, Shift).
        self.assertIn("'Shift-Ctrl-S': () => { if (handlers.onSaveAs) handlers.onSaveAs(); },", self.source)
        self.assertIn("'Shift-Cmd-S': () => { if (handlers.onSaveAs) handlers.onSaveAs(); },", self.source)
        self.assertIn("onSaveAs: () => _saveAs(content, st),", self.source)
        self.assertIn("onSaveAs: () => _saveAs(tab.el, st),", self.source)

    def test_save_as_creates_missing_targets_then_writes_content(self):
        body = _body(self.source, "_saveAs")
        # PUT /api/files/content 404s on missing files — touch first.
        self.assertIn("/api/files/touch", body)
        self.assertIn("/api/files/content", body)
        self.assertIn("method: 'PUT'", body)
        # The new file opens as a tab (project) or loads in the container.
        self.assertIn("_openTab(proj, newPath)", body)
        self.assertIn("_loadFile(containerEl, newPath)", body)
        # An existing target is never clobbered without confirmation.
        self.assertIn("Overwrite file?", body)

    def test_save_as_leaves_the_original_buffer_untouched(self):
        body = _body(self.source, "_saveAs")
        # No mutation of st.path / st.original — the copy goes to newPath only.
        self.assertNotIn("st.path =", body)
        self.assertNotIn("st.original =", body)


class IndentPickerWiringTests(unittest.TestCase):
    def setUp(self):
        self.source = _read_app()

    def test_settings_carry_the_use_tabs_flag(self):
        self.assertIn("useTabs: false,", self.source)
        modal = _body(self.source, "_showEditorSettings")
        self.assertIn('name="useTabs"', modal)
        self.assertIn("useTabs: !!values.useTabs", modal)

    def test_status_bar_indent_item_is_a_clickable_picker(self):
        # Both shells render the item as a clickable picker driven by _indentLabel.
        self.assertEqual(self.source.count('data-testid="ed-spaces" title="Indentation">${_indentLabel()}'), 2)
        self.assertIn("_showIndentMenu(spacesEl)", self.source)

    def test_picker_offers_two_four_eight_spaces_and_tab(self):
        menu = _body(self.source, "_showIndentMenu")
        for label in ("'2 spaces'", "'4 spaces'", "'8 spaces'", "+ 'Tab'"):
            self.assertIn(label, menu)
        setter = _body(self.source, "_setIndent")
        self.assertIn("_persistSettings({ tabSize, useTabs })", setter)
        self.assertIn("_applySettingsToOpenEditors()", setter)

    def test_indent_setting_applies_to_open_editors_and_new_mounts(self):
        apply_body = _body(self.source, "_applySettingsToOpenEditors")
        self.assertIn("st.cm.setOption('indentWithTabs', !!_editorSettings.useTabs);", apply_body)
        mount = _body(self.source, "_mountEditor")
        self.assertIn("indentWithTabs: !!_editorSettings.useTabs,", mount)


class MultiCursorWiringTests(unittest.TestCase):
    def setUp(self):
        self.source = _read_app()

    def test_editor_binds_ctrl_d_and_ctrl_shift_l(self):
        self.assertIn("'Ctrl-D': () => _selectNextOccurrence(cm),", self.source)
        self.assertIn("'Cmd-D': () => _selectNextOccurrence(cm),", self.source)
        self.assertIn("'Shift-Ctrl-L': () => _selectAllOccurrences(cm),", self.source)
        self.assertIn("'Shift-Cmd-L': () => _selectAllOccurrences(cm),", self.source)

    def test_edit_menu_exposes_both_commands(self):
        self.assertIn("label: 'Select Next Occurrence', hint: 'Ctrl+D'", self.source)
        self.assertIn("label: 'Select All Occurrences', hint: 'Ctrl+Shift+L'", self.source)

    def test_replace_all_is_not_rebuilt(self):
        # The find bar keeps its own replace-all; multi-cursor only selects.
        self.assertIn("function _findReplaceAll(st)", self.source)
        body = _body(self.source, "_selectNextOccurrence")
        self.assertNotIn("replaceRange", body)


def _extract_multicursor(source):
    """The multi-cursor helpers + cap constant, verbatim, for node execution."""
    const = re.search(r"^[ \t]*const MULTI_SELECT_CAP = \d+;$", source, re.MULTILINE)
    if not const:
        raise AssertionError("MULTI_SELECT_CAP not found in the frontend modules")
    parts = [const.group(0)]
    for name in ("_multiCursorSelections", "_multiCursorNeedle", "_selectNextOccurrence", "_selectAllOccurrences"):
        parts.append(_body(source, name))
    return "\n".join(parts)


_NODE_STUBS = """
// Minimal CodeMirror 5 surface used by the extracted helpers.
const CodeMirror = { cmpPos: (a, b) => (a.line - b.line) || (a.ch - b.ch) };
let notes = [];
const addNotification = (msg) => { notes.push(msg); };

function makeCm(text, selections) {
    const lines = text.split("\\n");
    const lineStart = [0];
    for (const l of lines) lineStart.push(lineStart[lineStart.length - 1] + l.length + 1);
    let sels = selections || [{ anchor: { line: 0, ch: 0 }, head: { line: 0, ch: 0 } }];
    return {
        getValue: () => text,
        listSelections: () => sels,
        setSelections: (s) => { sels = s; },
        getSelections: () => sels,
        indexFromPos: (p) => lineStart[p.line] + p.ch,
        posFromIndex: (i) => {
            let line = 0;
            while (line + 1 < lineStart.length && lineStart[line + 1] <= i) line++;
            return { line, ch: i - lineStart[line] };
        },
        findWordAt: (pos) => {
            const l = lines[pos.line];
            const isWord = (c) => /[A-Za-z0-9_]/.test(c);
            let a = pos.ch, b = pos.ch;
            while (a > 0 && isWord(l[a - 1])) a--;
            while (b < l.length && isWord(l[b])) b++;
            return { anchor: { line: pos.line, ch: a }, head: { line: pos.line, ch: b } };
        },
        scrollIntoView: () => {},
        focus: () => {},
    };
}
function assert(cond, msg) { if (!cond) { console.error(msg); process.exit(1); } }
"""

_NODE_ASSERTIONS = """
// 1. Ctrl+D on a collapsed cursor expands to the word and adds the next occurrence.
const doc = "foo bar foo\\nbaz foo qux";
let cm = makeCm(doc, [{ anchor: { line: 0, ch: 0 }, head: { line: 0, ch: 0 } }]);
_selectNextOccurrence(cm);
let sels = cm.getSelections();
assert(sels.length === 2, "Ctrl+D must add one selection");
assert(sels[0].anchor.line === 0 && sels[0].anchor.ch === 0, "first selection stays on the word");
assert(sels[1].anchor.line === 0 && sels[1].anchor.ch === 8, "next occurrence of 'foo' must be selected");
assert(sels[1].head.ch === 11, "occurrence must be selected whole");

// 2. Ctrl+D again walks to the following occurrence; then reports when exhausted.
_selectNextOccurrence(cm);
sels = cm.getSelections();
assert(sels.length === 3, "second Ctrl+D adds the third 'foo'");
assert(sels[2].anchor.line === 1 && sels[2].anchor.ch === 4, "third occurrence on line 2");
notes = [];
_selectNextOccurrence(cm);
assert(cm.getSelections().length === 3, "exhausted Ctrl+D must not add selections");
assert(notes.length === 1, "exhausted Ctrl+D must notify");

// 3. Ctrl+Shift+L selects every occurrence at once.
cm = makeCm(doc, [{ anchor: { line: 0, ch: 0 }, head: { line: 0, ch: 0 } }]);
_selectAllOccurrences(cm);
sels = cm.getSelections();
assert(sels.length === 3, "Ctrl+Shift+L must select all three 'foo'");

// 4. An existing multi-char selection is the needle (not the word under it).
cm = makeCm("xx yy zz xx yy", [{ anchor: { line: 0, ch: 0 }, head: { line: 0, ch: 5 } }]);
_selectNextOccurrence(cm);
sels = cm.getSelections();
assert(sels.length === 2, "selection-based Ctrl+D adds one");
assert(sels[1].anchor.ch === 9 && sels[1].head.ch === 14, "needle 'xx yy' found at its next spot");

// 5. Overlapping occurrences are skipped, not stacked.
cm = makeCm("aaa", [{ anchor: { line: 0, ch: 0 }, head: { line: 0, ch: 2 } }]);
_selectNextOccurrence(cm);
sels = cm.getSelections();
assert(sels.length === 1, "overlapping occurrence must be skipped");

// 6. Collapsed cursor on whitespace does nothing (no empty-needle selections).
cm = makeCm("a  b", [{ anchor: { line: 0, ch: 1 }, head: { line: 0, ch: 1 } }]);
_selectNextOccurrence(cm);
assert(cm.getSelections().length === 1, "whitespace cursor must not select");

console.log("OK");
"""


@unittest.skipUnless(shutil.which("node"), "node not available")
class MultiCursorNodeTests(unittest.TestCase):
    def test_multi_cursor_logic(self):
        source = _read_app()
        script = _NODE_STUBS + "\n" + _extract_multicursor(source) + "\n" + _NODE_ASSERTIONS
        with tempfile.NamedTemporaryFile("w", suffix=".mjs", delete=False, encoding="utf-8") as handle:
            handle.write(script)
            path = handle.name
        try:
            result = subprocess.run(["node", path], capture_output=True, text=True, timeout=30)
        finally:
            os.unlink(path)
        self.assertEqual(result.returncode, 0, result.stderr or result.stdout)
        self.assertIn("OK", result.stdout)


class StaleCommentTests(unittest.TestCase):
    def test_cdn_comment_replaced_by_the_vendoring_note(self):
        source = _read_app()
        self.assertNotIn("come from the CDN scripts in index.html", source)
        self.assertIn("vendored under /static/vendor/", source)


if __name__ == "__main__":
    unittest.main()
