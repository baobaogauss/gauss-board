import type { BoardToolPlugin } from '../core/types';
import { tr } from '../core/i18n';

/**
 * Hand (Pan) tool plugin — actual viewport panning is handled directly by BoardCanvas
 * in screen-space coordinates for 60fps zero-drift panning with stylus, mouse, or touch.
 */
export const handPlugin: BoardToolPlugin = {
  id: 'hand',
  get label(): string {
    return tr('Kéo bảng', 'Hand / Pan');
  },
  group: 'utility',
  shortcut: 'h',
  availableOnStudentTV: true,
  cursorStyle: 'grab',
};
