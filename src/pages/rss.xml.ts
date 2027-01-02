import { getCollection } from 'astro:content'
import rss from '@astrojs/rss'
import type { APIContext } from 'astro'
import { published, publicationDate } from '../lib/published'
import { generateDescription } from '../lib/prose'
import { readingForFeed } from '../lib/feed-reading'

export async function GET(context: APIContext) {
  const transmissions = published(await getCollection('transmissions'))
  // Mirror the archive's NEWEST order for both essays and seeds. On ties,
  // terminal-only stories follow numbered entries, including 053 and 056.
  const terminalOnly = ({ data }: (typeof transmissions)[number]) =>
    Number(data.id >= 999 && data.tags.includes('terminal'))
  const sorted = transmissions.sort(
    (a, b) => b.data.date.getTime() - a.data.date.getTime()
      || terminalOnly(a) - terminalOnly(b)
      || b.data.id - a.data.id
      || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0),
  )

  return rss({
    title: 'TRANSMISSIONS // PROTOCOL',
    description:
      'Philosophical transmissions on AI interaction, consciousness, grief, and creative process. By Travis Bonnet.',
    site: new URL('/transmissions/', context.site),
    items: sorted.map((t) => {
      const link = `/transmissions/${t.slug}/`
      const articleUrl = new URL(link, context.site)

      return {
        title: t.data.title,
        pubDate: publicationDate(t.data),
        description: t.data.description || generateDescription(t.body, t.data.key_quote),
        content: readingForFeed(t, articleUrl),
        link,
        categories: t.data.tags,
      }
    }),
    xmlns: { atom: 'http://www.w3.org/2005/Atom' },
    customData:
      '<language>en-us</language>' +
      '<atom:link href="https://travisbreaks.org/transmissions/rss.xml" rel="self" type="application/rss+xml" />',
  })
}
