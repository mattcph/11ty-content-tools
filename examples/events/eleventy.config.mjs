import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentPlugin, loadConfigs } from '11ty-content-tools/eleventy';

import { frontendPlugin } from '11ty-content-tools/frontend';

const root = dirname(fileURLToPath(import.meta.url));
const settings = await loadConfigs(root);
export default function(config) {
  config.addPlugin(contentPlugin, { settings, preview: process.env.CONTENT_TOOLS_PREVIEW === '1' || process.env.ELEVENTY_RUN_MODE === 'serve', sitemap: true });
  config.addPlugin(frontendPlugin, { settings });
  config.addPassthroughCopy({ [join(root, 'src/assets')]: 'assets' });
  return { dir: { input: relative(process.cwd(), join(root, 'src')) || '.', output: relative(process.cwd(), join(root, 'dist')) }, templateFormats: ['md', 'njk', '11ty.js'], markdownTemplateEngine: false, htmlTemplateEngine: 'njk' };
}
