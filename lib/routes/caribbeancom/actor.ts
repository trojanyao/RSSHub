import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, Route } from '@/types';
import { ViewType } from '@/types';
import { getRouteLimit } from '@/utils/route-limit';

import { buildMovieItems, extractMovieIds, fetchEucJpHtml, SITE_URL } from './utils';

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
        nsfw: true,
    },
    radar: [
        {
            source: ['www.caribbeancom.com/search_act/:id/1.html', 'www.caribbeancom.com/search_act/:id/'],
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

    const limit = getRouteLimit(ctx, 20);
    const actorUrl = `${SITE_URL}/search_act/${id}/1.html`;
    const html = await fetchEucJpHtml(actorUrl);
    const { pageTitle, movieIds } = extractMovieIds(html, limit);
    const items = await buildMovieItems(movieIds);

    return {
        title: pageTitle || `カリビアンコム - ${id}`,
        link: actorUrl,
        language: 'ja',
        item: items,
    };
}
