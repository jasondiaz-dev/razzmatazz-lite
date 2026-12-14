import { writeFileSync } from 'node:fs';
import { storyStructure } from './structure';

writeFileSync('tools/storydeep/structure.json', JSON.stringify(storyStructure(), null, 2) + '\n');
