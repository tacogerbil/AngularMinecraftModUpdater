import { DependencyKind, JarRequirements } from './requirements.types';

/** One line of the panel: a label and the text next to it. */
export interface RequirementLine {
  label: string;
  text: string;
}

const KIND_LABELS: [DependencyKind, string][] = [
  ['required', 'Required'],
  ['optional', 'Optional'],
  ['incompatible', 'Incompatible'],
  ['discouraged', 'Discouraged']
];

/**
 * Turns parsed requirements into display lines, skipping empty groups.
 * Example: `{ label: 'Required', text: 'create [6.0.0,), sodium >=0.6' }`.
 */
export function requirementLines(req: JarRequirements): RequirementLine[] {
  const lines: RequirementLine[] = [];
  if (req.loader) {
    lines.push({ label: req.loader.name, text: req.loader.range });
  }
  if (req.languageLoader) {
    lines.push({ label: 'Language loader', text: req.languageLoader });
  }
  if (req.minecraft) lines.push({ label: 'Minecraft', text: req.minecraft });
  for (const [kind, label] of KIND_LABELS) {
    const deps = req.mods.filter((m) => m.kind === kind);
    if (deps.length > 0) {
      lines.push({
        label,
        text: deps.map((d) => `${d.id} ${d.range}`).join(', ')
      });
    }
  }
  return lines;
}
