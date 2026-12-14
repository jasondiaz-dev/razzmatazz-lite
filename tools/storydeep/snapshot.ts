import { writeFileSync } from 'node:fs';
import { storyStructure } from './structure';

if (process.env.STORY_SNAPSHOT !== '1') {
  console.error('Set STORY_SNAPSHOT=1 to update the story structure baseline.');
  process.exit(1);
}

writeFileSync('tools/storydeep/structure.json', JSON.stringify(storyStructure(), null, 2) + '\n');
