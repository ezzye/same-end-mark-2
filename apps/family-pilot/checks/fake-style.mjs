// Minimal inline-style fixture: custom-property values and priorities are per element.
export function fakeStyle() {
  const priorities = new Map();
  return {
    setProperty(name, value, priority = '') {
      name = String(name); value = String(value); priority = String(priority).toLowerCase();
      if (value === '') { this.removeProperty(name); return; }
      if (priority !== '' && priority !== 'important') return;
      this[name] = value;
      if (priority) priorities.set(name, priority); else priorities.delete(name);
    },
    getPropertyValue(name) { return this[String(name)] ?? ''; },
    getPropertyPriority(name) { return priorities.get(String(name)) ?? ''; },
    removeProperty(name) {
      name = String(name); const previous = this.getPropertyValue(name);
      delete this[name]; priorities.delete(name); return previous;
    }
  };
}
