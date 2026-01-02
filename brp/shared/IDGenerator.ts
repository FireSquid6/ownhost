export class IDGenerator {
  private nextId: number = 0;
  private availableIds: Set<number> = new Set();

  get(): number {
    // Reuse relinquished IDs first for memory efficiency
    if (this.availableIds.size > 0) {
      const id = this.availableIds.values().next().value!;
      this.availableIds.delete(id);
      return id;
    }

    // Otherwise, generate a new ID
    return this.nextId++;
  }

  relinquish(id: number): void {
    // Add the ID back to the available pool
    this.availableIds.add(id);
  }
}
