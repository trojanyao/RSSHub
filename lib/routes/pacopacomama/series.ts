import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, Route } from '@/types';
import { ViewType } from '@/types';
import ofetch from '@/utils/ofetch';

import type { PacopacomamaListResponse } from './utils';
import { buildMovieItems, getLimit, SITE_URL } from './utils';

export const route: Route = {
    path: '/series/:id',
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/pacopacomama/series/475',
    parameters: {
        id: 'Series numeric ID, e.g. `475` from `www.pacopacomama.com/search/?sr=475`',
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
    const data = await ofetch<PacopacomamaListResponse>(`${SITE_URL}/dyn/phpauto/movie_lists/series/list_${id}_0.json`);
    const rows = data.Rows ?? [];
    const seriesName = rows[0]?.Series || `Series ${id}`;
    const items = await buildMovieItems(rows.slice(0, limit));

    return {
        title: `パコパコママ | ${seriesName}`,
        link: `${SITE_URL}/search/?sr=${id}`,
        language: 'ja',
        item: items,
    };
}
