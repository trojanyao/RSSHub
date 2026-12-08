import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, Route } from '@/types';
import { ViewType } from '@/types';
import ofetch from '@/utils/ofetch';
import { getRouteLimit } from '@/utils/route-limit';

import type { OnePondoListResponse } from './utils';
import { buildMovieItems, SITE_URL } from './utils';

export const route: Route = {
    path: '/series/:id',
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/1pondo/series/623',
    parameters: {
        id: 'Series numeric ID, e.g. `623` from `www.1pondo.tv/list/?s=623`',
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
    name: 'Series',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const id = ctx.req.param('id');
    if (!id || !/^\d+$/.test(id)) {
        throw new InvalidParameterError(`Invalid series ID: ${id ?? ''}. Expected a numeric ID.`);
    }

    const limit = getRouteLimit(ctx, 20);
    const data = await ofetch<OnePondoListResponse>(`${SITE_URL}/dyn/phpauto/movie_lists/series/list_${id}_0.json`);
    const rows = data.Rows ?? [];
    const seriesName = rows[0]?.Series || `Series ${id}`;
    const items = await buildMovieItems(rows.slice(0, limit));

    return {
        title: `${seriesName} - 一本道`,
        link: `${SITE_URL}/list/?s=${id}`,
        language: 'ja',
        item: items,
    };
}
