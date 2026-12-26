import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, Route } from '@/types';
import { ViewType } from '@/types';

import { buildMovieItems, extractMovieEntries, fetchEucJpHtml, getLimit, SITE_URL } from './utils';

export const route: Route = {
    path: '/actor/:id',
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/caribbeancom/actor/8892',
    parameters: {
        id: 'Actress numeric ID, e.g. `8892` from `www.caribbeancom.com/search_act/8892/1.html`',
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
            source: ['www.caribbeancom.com/search_act/:id/*', 'www.caribbeancom.com/search_act/:id'],
            target: '/actor/:id',
        },
        {
            source: ['en.caribbeancom.com/eng/search_act/:id/*', 'en.caribbeancom.com/eng/search_act/:id'],
            target: '/actor/:id',
        },
    ],
    name: 'Actress',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const id = ctx.req.param('id');
    if (!id || !/^\d+$/.test(id)) {
        throw new InvalidParameterError(`Invalid actress ID: ${id ?? ''}. Expected a numeric ID.`);
    }

    const limit = getLimit(ctx, 20);
    const actorUrl = `${SITE_URL}/search_act/${id}/1.html`;
    const html = await fetchEucJpHtml(actorUrl);
    const { pageTitle, movies } = extractMovieEntries(html, limit);
    const items = await buildMovieItems(movies);

    return {
        title: pageTitle || `カリビアンコム - ${id}`,
        link: actorUrl,
        language: 'ja',
        item: items,
    };
}
