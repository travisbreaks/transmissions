import { defineCollection, z } from 'astro:content'

const transmissions = defineCollection({
  type: 'content',
  schema: z.object({
    title: z.string(),
    description: z.string().optional(),
    date: z.coerce.date(),
    // Incident day can differ from first publication. A local commit is not a release receipt.
    date_role: z.literal('archive').optional(),
    date_precision: z.enum(['day', 'month']).optional(),
    published_date: z.union([z.date(), z.string().date().transform(day => new Date(day))]).optional(),
    // Legacy editorial rating. Keep existing values without displaying them or
    // requiring a rating for new entries.
    confidence: z.number().min(0).max(100).optional(),
    tags: z.array(z.string()),
    key_quote: z.string(),
    source_platform: z.string().default('chatgpt'),
    source_id: z.string().optional(),
    id: z.number(),
    // Declared, never inferred. 'essay' is a written transmission; 'seed' is a
    // premise in the queue (a title, a key quote, an abstract). The archive
    // marks and counts the two separately. Declared because word count lies:
    // 050 (119 words) and 054 (473) are finished, narrated pieces, and any
    // threshold would file them with the stubs.
    form: z.enum(['essay', 'seed']).default('seed'),
    draft: z.boolean().default(false),
    // Dated correction notice for substantive post-publication edits. Rendered by
    // the page template OUTSIDE the narrated body, so it never desyncs a timing
    // sidecar and is never read aloud. Format: "Correction, <Month D, YYYY>: ...".
    corrected: z.string().optional(),
    // editorial frame shown BEFORE the essay, outside the narrated body (e.g. "An account of the first night, September 6, 2026.")
    note: z.string().optional(),
    source_notes: z.array(z.object({
      text: z.string().min(1),
      source: z.object({ label: z.string().min(1), url: z.string().url().startsWith('https://') }).optional(),
    })).min(1).optional(),
    // Published uses of this entry. Only a direct citation earns an archive credit.
    external_references: z.array(z.object({
      kind: z.enum(['citation', 'discussion', 'quotation']),
      publisher: z.string().min(1),
      note: z.string().min(1),
      link_text: z.string().min(1),
      url: z.string().url().startsWith('https://'),
    })).min(1).optional(),
  }),
})

const projects = defineCollection({
  type: 'content',
  schema: z.object({
    name: z.string(),
    category: z.string(),
    status: z.enum(['BUILD NOW', 'PRIORITIZE', 'SUSTAIN', 'WATCH', 'KILL/ARCHIVE']),
    enjoyment: z.number().min(0).max(10),
    resources: z.number().min(0).max(10),
    viability: z.number().min(0).max(10),
    scale: z.number().min(0).max(10),
    action: z.string(),
    tags: z.array(z.string()).default([]),
    stack: z.array(z.string()).default([]),
    deploy_url: z.string().optional(),
    git_dir: z.string().optional(),
    date: z.coerce.date(),
  }),
})

export const collections = { transmissions, projects }
