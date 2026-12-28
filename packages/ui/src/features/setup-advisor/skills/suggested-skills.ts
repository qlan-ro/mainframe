import type { AutomationRecommendation as Rec } from '@qlan-ro/mainframe-types';
import type { SkillRow, SkillRows } from './skill-rows';

export function recommendedSkills(rows: SkillRows, recs: Rec[]) {
  const files = recs.filter((rec) => rec.category === 'skills' && rec.targetPath);
  const suggested: SkillRow[] = [];
  for (const rec of recs) {
    if (rec.category !== 'skills' || !rec.source) continue;
    const skillId = rec.command.match(/--skill\s+([\w.-]+)/)?.[1];
    if (!skillId) continue;
    const source = rec.source.repo;
    const key = source + '/' + skillId;
    if (rows.installed.some((row) => row.key === key)) continue;
    suggested.push({
      key,
      skillId,
      name: rec.title,
      source,
      installs: rec.source.installs,
      isOfficial: rec.provenance === 'vendor-official',
      scopes: [],
      reason: rec.why,
      thirdParty: rec.provenance === 'third-party',
    });
  }
  const available = rows.available.filter((row) => !suggested.some((item) => item.key === row.key));
  return { ...rows, available, files, suggested };
}
