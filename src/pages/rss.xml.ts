import { getCollection } from 'astro:content'
import rss from '@astrojs/rss'
import type { APIContext } from 'astro'
import { published } from '../lib/published'
import { cleanProse } from '../lib/prose'

export async function GET(context: APIContext) {
  const transmissions = published(await getCollection('transmissions'))
  const sorted = transmissions.sort(
    (a, b) => b.data.date.getTime() - a.data.date.getTime(),
  )

  return rss({
    title: 'TRANSMISSIONS // PROTOCOL',
    description:
      'Philosophical transmissions on AI interaction, consciousness, grief, and creative process. By Travis Bonnet.',
    site: context.site!,
    items: sorted.map((t) => {
      const body = t.body || ''
      // Same defect the card summaries had: stripping markdown characters alone
      // left the audio player's control text ("Listen · ~13 min ... 0:00 --:--")
      // at the head of every narrated item's description.
      const clean = cleanProse(body)
      const desc =
        t.data.description ||
        (clean.length <= 155
          ? clean
          : clean.substring(0, 155).replace(/\s+\S*$/, '') + '...')
      const link = `/transmissions/${t.slug}/`
      const hasNotes = t.data.note || t.data.corrected || t.data.source_notes || t.data.external_references
      const articleUrl = new URL(link, context.site)

      return {
        title: t.data.title,
        pubDate: t.data.date,
        description: desc,
        content: hasNotes
          ? `<p>See the <a href="${articleUrl.href}">editorial notes in the current edition</a> when citing this entry.</p>\n\n${body}`
          : body,
        link,
        categories: t.data.tags,
      }
    }),
    customData: '<language>en-us</language>',
  })
}
