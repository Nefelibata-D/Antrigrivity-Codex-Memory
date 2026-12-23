export const MODEL_FAMILIES = [
  {
    id: 'gemini-4-carbon',
    label: 'Gemini Carbon',
    efforts: [
      ['low', 'Low'],
      ['medium', 'Medium'],
      ['high', 'High'],
    ],
    defaultEffort: 'medium',
  },
  {
    id: 'gemini-4-neon',
    label: 'Gemini Neon',
    efforts: [
      ['low', 'Low'],
      ['medium', 'Medium'],
      ['high', 'High'],
      ['xhigh', 'Extra High'],
    ],
    defaultEffort: 'medium',
  },
  {
    id: 'gemini-helium',
    label: 'Gemini Helium',
    efforts: [
      ['low', 'Low'],
      ['medium', 'Medium'],
      ['high', 'High'],
      ['xhigh', 'Extra High'],
    ],
    defaultEffort: 'medium',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini Hydrogen',
    efforts: [
      ['low', 'Low'],
      ['medium', 'Medium'],
      ['high', 'High'],
      ['xhigh', 'Extra High'],
    ],
    defaultEffort: 'medium',
  },
];

export function getModelFamily(id) {
  return MODEL_FAMILIES.find((m) => m.id === id) || MODEL_FAMILIES[3];
}

export function parseModelId(raw) {
  const s = String(raw || '').trim().toLowerCase().replace(/^gemini-4-helium/, 'gemini-helium');
  for (const fam of MODEL_FAMILIES) {
    if (s === fam.id) return { family: fam.id, effort: fam.defaultEffort };
    if (s.startsWith(`${fam.id}-`)) {
      const eff = s.slice(fam.id.length + 1);
      const valid = fam.efforts.some(([e]) => e === eff);
      return { family: fam.id, effort: valid ? eff : fam.defaultEffort };
    }
  }
  return { family: 'gemini-4-hydrogen', effort: 'medium' };
}

export function composeModelId(familyId, effortId) {
  const fam = getModelFamily(familyId);
  const eff = fam.efforts.some(([e]) => e === effortId) ? effortId : fam.defaultEffort;
  return `${fam.id}-${eff}`;
}

export function formatModelLabel(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const { family, effort } = parseModelId(s);
  const fam = getModelFamily(family);
  const matchedEff = fam.efforts.find(([e]) => e === effort);
  const norm = s.toLowerCase().replace(/^gemini-4-helium/, 'gemini-helium');
  if (norm === fam.id || norm.startsWith(`${fam.id}-`)) {
    return `${fam.label} (${matchedEff ? matchedEff[1] : effort})`;
  }
  return s;
}
