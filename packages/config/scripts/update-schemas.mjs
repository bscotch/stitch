import { pathy } from '@bscotch/pathy';
import { z } from 'zod';
import { jsonSchemaUrl, stitchConfigSchema } from '../dist/schema.js';

const schemasDir = pathy('./schemas');
await schemasDir.ensureDirectory();

const asSchema = z.toJSONSchema(stitchConfigSchema, {
  target: 'draft-7',
  // Describe what may be written in a config file, where nothing is required
  io: 'input',
  unrepresentable: 'any',
});
// Editors don't need the '$schema' property described
delete asSchema.properties.$schema;
asSchema.$id = jsonSchemaUrl;

await schemasDir.join(`stitch.config.schema.json`).write(asSchema);
