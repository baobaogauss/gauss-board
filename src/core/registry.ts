import type {
  BoardToolPlugin,
  WindowRole,
} from './types';

export class ToolRegistry {
  private readonly plugins = new Map<string, BoardToolPlugin>();

  register(plugin: BoardToolPlugin): void {
    this.plugins.set(plugin.id, plugin);
  }

  get(id: string): BoardToolPlugin | undefined {
    return this.plugins.get(id);
  }

  getAll(): BoardToolPlugin[] {
    return Array.from(this.plugins.values());
  }

  getForRole(role: WindowRole): BoardToolPlugin[] {
    const plugins = this.getAll();

    return role === 'student'
      ? plugins.filter((plugin) => plugin.availableOnStudentTV)
      : plugins;
  }
}

export const toolRegistry = new ToolRegistry();