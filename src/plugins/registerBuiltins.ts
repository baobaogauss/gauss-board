import { toolRegistry } from '../core/registry';
import { inkPlugin } from './inkPlugin';
import { highlighterPlugin } from './highlighterPlugin';
import { eraserPlugin } from './eraserPlugin';
import { selectPlugin } from './selectPlugin';
import { handPlugin } from './handPlugin';
import { geometryPlugin } from './geometryPlugin';
import { solid3dPlugin } from './solid3dPlugin';
import { pdfGapPlugin } from './pdfGapPlugin';

export function registerBuiltins(): void {
  const plugins = [
    inkPlugin,
    highlighterPlugin,
    eraserPlugin,
    selectPlugin,
    handPlugin,
    geometryPlugin,
    solid3dPlugin,
    pdfGapPlugin,
  ];

  for (const plugin of plugins) {
    if (toolRegistry.get(plugin.id) !== plugin) {
      toolRegistry.register(plugin);
    }
  }
}