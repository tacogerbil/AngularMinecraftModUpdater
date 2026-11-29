/** Which result sections are collapsed. Everything starts expanded. */
export class CollapseState {
  private readonly collapsed = new Set<string>();

  isCollapsed(key: string): boolean {
    return this.collapsed.has(key);
  }

  toggle(key: string): void {
    if (!this.collapsed.delete(key)) this.collapsed.add(key);
  }
}
