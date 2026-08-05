import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorState } from '@tiptap/pm/state';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

/**
 * Non-printing characters (spec §11).
 *
 * The whole point of this feature is that it is *purely visual*: it shows
 * where spaces, paragraph marks, tabs, line breaks, and page breaks are
 * without touching the document.
 *
 * It is therefore implemented as ProseMirror **decorations**, not as content.
 * Consequences that the spec demands and this approach gives for free:
 *   - the stored JSON is byte-identical whether the toggle is on or off;
 *   - undo history is unaffected (no transaction changes the doc);
 *   - print output can simply not render them (they live in the editor view).
 *
 * A naive implementation that inserted "¶" characters into the text would
 * violate every one of those.
 */

export const nonPrintingKey = new PluginKey<boolean>('flowNonPrintingChars');

type NonPrintingOptions = { visible: boolean };
type NonPrintingStorage = { visible: boolean };

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    nonPrintingChars: {
      setNonPrintingChars: (visible: boolean) => ReturnType;
    };
  }
  interface Storage {
    nonPrintingChars: NonPrintingStorage;
  }
}

function buildDecorations(doc: ProseMirrorNode): DecorationSet {
  const decorations: Decoration[] = [];

  doc.descendants((node, pos) => {
    if (node.isText) {
      const text = node.text ?? '';
      for (let i = 0; i < text.length; i++) {
        const char = text[i];
        if (char === ' ') {
          // Inline widget rendered *between* characters — the space itself is
          // untouched, we just draw a dot over the gap.
          decorations.push(
            Decoration.widget(pos + i + 1, () => marker('·', 'npc-space'), {
              side: -1,
              // Excluded from copy/paste and from the accessibility tree.
              ignoreSelection: true,
            }),
          );
        } else if (char === '\t') {
          decorations.push(
            Decoration.widget(pos + i + 1, () => marker('→', 'npc-tab'), {
              side: -1,
              ignoreSelection: true,
            }),
          );
        }
      }
      return true;
    }

    if (node.type.name === 'hardBreak') {
      decorations.push(Decoration.widget(pos + 1, () => marker('↵', 'npc-break'), { side: -1 }));
      return false;
    }

    // Paragraph mark at the end of each block that holds inline content.
    if (node.isBlock && node.type.name === 'paragraph') {
      decorations.push(
        Decoration.widget(pos + node.nodeSize - 1, () => marker('¶', 'npc-para'), { side: 1 }),
      );
      return true;
    }

    if (node.type.name === 'pageBreak') {
      decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'npc-page-break' }));
      return false;
    }

    return true;
  });

  return DecorationSet.create(doc, decorations);
}

function marker(glyph: string, className: string): HTMLElement {
  const span = document.createElement('span');
  span.className = `npc ${className}`;
  span.textContent = glyph;
  // Never selectable, never announced, never printed.
  span.setAttribute('aria-hidden', 'true');
  span.contentEditable = 'false';
  return span;
}

export const NonPrintingChars = Extension.create<NonPrintingOptions, NonPrintingStorage>({
  name: 'nonPrintingChars',

  addOptions() {
    return { visible: false };
  },

  addStorage() {
    return { visible: this.options?.visible ?? false };
  },

  addCommands() {
    return {
      setNonPrintingChars:
        (visible: boolean) =>
        ({ editor }) => {
          editor.storage.nonPrintingChars.visible = visible;
          // Force the plugin to recompute without dispatching a doc change,
          // so the document itself — and undo history — stay untouched.
          editor.view.dispatch(editor.state.tr.setMeta(nonPrintingKey, visible));
          return true;
        },
    };
  },

  addProseMirrorPlugins() {
    // The Plugin spec's `init`/`apply` below are plain function properties,
    // not arrow functions, so their own `this` is the plugin instance, not
    // the TipTap extension — capturing `this` here is the standard way to
    // reach `extension.storage` from inside them.
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const extension = this;
    return [
      new Plugin<DecorationSet>({
        key: nonPrintingKey,
        state: {
          init(_, state: EditorState) {
            return extension.storage.visible ? buildDecorations(state.doc) : DecorationSet.empty;
          },
          apply(tr, value, _old, newState) {
            const meta = tr.getMeta(nonPrintingKey) as boolean | undefined;
            const visible = meta ?? extension.storage.visible;
            if (!visible) return DecorationSet.empty;
            if (meta !== undefined || tr.docChanged) return buildDecorations(newState.doc);
            return value.map(tr.mapping, tr.doc);
          },
        },
        props: {
          decorations(state) {
            return this.getState(state) ?? DecorationSet.empty;
          },
        },
      }),
    ];
  },
});
