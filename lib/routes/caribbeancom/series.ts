import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, Route } from '@/types';
import { ViewType } from '@/types';

import { buildMovieItems, extractMovieEntries, fetchEucJpHtml, getLimit, SITE_URL } from './utils';

export const route: Route = {
    path: '/series/:id',
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/caribbeancom/series/66',
    parameters: {
        id: 'Series numeric ID, e.g. `66` from `www.caribbeancom.com/series/66/index.html`',
    },
    features: {
        requireConfig: false,
        requirePuppeteer: false,
        antiCrawler: false,
        supportBT: false,
        supportPodcast: false,
        supportScihub: false,
        supportRadar: true,
        nsfw: true,
    },
    radar: [
        {
            source: ['www.caribbeancom.com/series/:id/*', 'www.caribbeancom.com/series/:id'],
            target: '/series/:id',
        },
        {
            source: ['en.caribbeancom.com/eng/series/:id/*', 'en.caribbeancom.com/eng/series/:id'],
            target: '/series/:id',
        },
    ],
    name: 'Series',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const id = ctx.req.param('id');
    if (!id || !/^\d+$/.test(id)) {
        throw new InvalidParameterError(`Invalid series ID: ${id ?? ''}. Expected a numeric ID.`);
    }

    const limit = getLimit(ctx, 20);
    const seriesUrl = `${SITE_URL}/series/${id}/index.html`;
    const html = await fetchEucJpHtml(seriesUrl);
    const { pageTitle, movies } = extractMovieEntries(html, limit);
    const items = await buildMovieItems(movies);
    const seriesTitle = pageTitle.split('|')[0]?.trim() || id;

    return {
        title: `カリビアンコム | ${seriesTitle}`,
        link: seriesUrl,
        language: 'ja',
        item: items,
    };
}
