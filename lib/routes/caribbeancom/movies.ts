import type { Context } from 'hono';

import InvalidParameterError from '@/errors/types/invalid-parameter';
import type { Data, Route } from '@/types';
import { ViewType } from '@/types';

import { buildMovieItems, extractMovieEntries, fetchEucJpHtml, getLimit, SITE_URL } from './utils';

export const route: Route = {
    path: ['/movies/:category?', '/'],
    categories: ['multimedia'],
    view: ViewType.Videos,
    example: '/caribbeancom/movies',
    parameters: {
        category: 'Category list slug from `listpages/{category}1.htm`, defaults to `all` (e.g. `all`, `original`, `creampie`)',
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
            title: 'Movies',
            source: ['www.caribbeancom.com/', 'www.caribbeancom.com/index2.htm'],
            target: '/movies',
        },
        {
            title: 'Category',
            source: ['www.caribbeancom.com/listpages/:category'],
            target: '/movies/:category',
        },
        {
            title: 'Movies',
            source: ['en.caribbeancom.com/', 'en.caribbeancom.com/eng/index.html', 'en.caribbeancom.com/eng/index2.htm'],
            target: '/movies',
        },
        {
            title: 'Category',
            source: ['en.caribbeancom.com/eng/listpages/:category'],
            target: '/movies/:category',
        },
    ],
    name: 'Movies',
    maintainers: ['trojanyao'],
    handler,
};

async function handler(ctx: Context): Promise<Data> {
    const rawCategory = ctx.req.param('category') ?? 'all';
    const category = rawCategory.replace(/\d+\.html?$/i, '');
    if (!/^[\w-]+$/.test(category)) {
        throw new InvalidParameterError(`Invalid Caribbeancom category: ${rawCategory}`);
    }

    const limit = getLimit(ctx, 20);
    const listUrl = `${SITE_URL}/listpages/${category}1.htm`;
    const html = await fetchEucJpHtml(listUrl);
    const { pageTitle, movies } = extractMovieEntries(html, limit);
    const items = await buildMovieItems(movies);

    return {
        title: category === 'all' ? 'カリビアンコム' : `カリビアンコム | ${pageTitle || category}`,
        link: listUrl,
        language: 'ja',
        item: items,
    };
}
