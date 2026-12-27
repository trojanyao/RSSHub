import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, Route } from '@/types';
import { ViewType } from '@/types';
import ofetch from '@/utils/ofetch';

import type { PacopacomamaListResponse } from './utils';
import { buildMovieItems, getLimit, SITE_URL } from './utils';

export const route: Route = {
    path: '/actress/:id',
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/pacopacomama/actress/9042',
    parameters: {
        id: 'Actress numeric ID, e.g. `9042` from `www.pacopacomama.com/search/?a=9042`',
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
    const data = await ofetch<PacopacomamaListResponse>(`${SITE_URL}/dyn/phpauto/movie_lists/actresses/list_${id}_0.json`);
    const rows = data.Rows ?? [];
    const actressName = rows[0]?.ActressesList?.[id]?.NameJa || rows[0]?.ActressesList?.[id]?.NameEn || rows[0]?.Actor || `Actress ${id}`;
    const items = await buildMovieItems(rows.slice(0, limit));

    return {
        title: `パコパコママ | ${actressName}`,
        link: `${SITE_URL}/search/?a=${id}`,
        language: 'ja',
        item: items,
    };
}
