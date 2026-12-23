import { load } from 'cheerio';
import type { Context } from 'hono';
import pMap from 'p-map';

import type { Data, DataItem, Route } from '@/types';
import { ViewType } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';

const getRouteLimit = (ctx: { req: { query: (key: string) => string | undefined } }, defaultLimit: number) => {
    const requested = Number.parseInt(ctx.req.query('limit') ?? '', 10);
    return requested > 0 ? requested : defaultLimit;
};

const SITE_URL = 'https://www.mgstage.com';
const DEFAULT_SEARCH = 'search_word=&sort=new&list_cnt=60&type=top';
const REQUEST_HEADERS = {
    Cookie: 'adc=1',
};

export const route: Route = {
    path: ['/:search?', '/'],
    name: '作品搜索',
    url: 'mgstage.com',
    maintainers: ['trojanyao'],
    example: '/mgstage/search_word=&sort=new&list_cnt=60&type=top',
    parameters: {
        search: '页面搜索参数，`cSearch.php?` 之后的部分（省略时默认按最新排序）',
    },
    description: 'MGS 動画作品更新',
    categories: ['multimedia'],
    view: ViewType.Videos,
    features: {
        requireConfig: false,
        requirePuppeteer: false,
        antiCrawler: false,
        supportBT: false,
        supportPodcast: false,
        supportScihub: false,
        nsfw: true,
    },
    handler,
};

interface ListEntry {
    title: string;
    link: string;
    fallbackCover?: string;
    fallbackAuthor?: string;
}

const INFO_LABELS = new Set(['出演', 'メーカー', '収録時間', '品番', '配信開始日', '商品発売日', 'シリーズ', 'レーベル', 'ジャンル']);

function renderTwoColumnGrid(urls: string[]): string {
    const columns = 2;
    const rows: string[] = [];
    for (let i = 0; i < urls.length; i += columns) {
        const cells = urls
            .slice(i, i + columns)
            .map((imgUrl) => `<td align="center" valign="middle" style="text-align:center;vertical-align:middle;"><img src="${imgUrl}" /></td>`)
            .join('');
        rows.push(`<tr>${cells}</tr>`);
    }
    return `<table><tbody>${rows.join('')}</tbody></table>`;
}

async function fetchProductDetail(entry: ListEntry): Promise<DataItem> {
    const cached = await cache.tryGet(`mgstage:product:v7:${entry.link}`, async () => {
        const html = await ofetch<string>(entry.link, {
            headers: REQUEST_HEADERS,
        });
        const $ = load(html);

        const coverUrl = $('a.link_magnify').attr('href') || $('.detail_photo img').attr('src') || entry.fallbackCover;
        const sampleUrls = [
            ...new Set(
                $('#sample-photo a.sample_image')
                    .toArray()
                    .map((el) => $(el).attr('href'))
                    .filter((href): href is string => Boolean(href))
            ),
        ];

        let pubDateStr: string | undefined;
        let actorText: string | undefined;
        let makerText: string | undefined;
        const categories: string[] = [];
        const infoRows: string[] = [];

        $('.detail_data tr').each((_, tr) => {
            const $tr = $(tr);
            const rawLabel = $tr.find('th').text().trim();
            const label = rawLabel.replace(/[：:]\s*$/, '');
            const $td = $tr.find('td');

            if (INFO_LABELS.has(label)) {
                const links = $td
                    .find('a')
                    .toArray()
                    .map((el) => {
                        const $a = $(el);
                        const text = $a.text().replaceAll(/\s+/g, ' ').trim();
                        const href = $a.attr('href');
                        if (!text) {
                            return '';
                        }
                        return href ? `<a href="${new URL(href, SITE_URL).href}">${text}</a>` : text;
                    })
                    .filter(Boolean);
                const valueHtml = links.length > 0 ? links.join(' ') : $td.text().replaceAll(/\s+/g, ' ').trim();
                if (valueHtml) {
                    infoRows.push(
                        `<tr><td dir="rtl" align="right" nowrap style="text-align:right;white-space:nowrap;">${label}</td><td>&nbsp;&nbsp;&nbsp;</td><td>${valueHtml}</td></tr>`
                    );
                }
            }

            if (label === '配信開始日' || (!pubDateStr && label === '商品発売日')) {
                const match = /(\d{4}\/\d{1,2}\/\d{1,2})/.exec($td.text());
                if (match?.[1]) {
                    pubDateStr = match[1].replaceAll('/', '-');
                }
            } else if (label === '出演') {
                actorText = $td.text().replaceAll(/\s+/g, ' ').trim() || undefined;
            } else if (label === 'メーカー') {
                makerText = $td.text().replaceAll(/\s+/g, ' ').trim() || undefined;
                if (makerText) {
                    categories.push(makerText);
                }
            } else if (label === 'シリーズ' || label === 'レーベル') {
                const text = $td.text().replaceAll(/\s+/g, ' ').trim();
                if (text) {
                    categories.push(text);
                }
            } else if (label === 'ジャンル') {
                for (const el of $td.find('a').toArray()) {
                    const tag = $(el).text().trim();
                    if (tag) {
                        categories.push(tag);
                    }
                }
            }
        });

        const descriptionParts: string[] = [];
        if (infoRows.length > 0) {
            descriptionParts.push(`<table><tbody>${infoRows.join('')}</tbody></table>`);
        }
        if (coverUrl) {
            descriptionParts.push(`<p><img src="${coverUrl}" /></p>`);
        }
        if (sampleUrls.length > 0) {
            descriptionParts.push(renderTwoColumnGrid(sampleUrls));
        }

        const item: DataItem = {
            title: entry.title,
            link: entry.link,
            description: descriptionParts.join(''),
        };

        if (pubDateStr) {
            item.pubDate = parseDate(pubDateStr);
        }
        const author = actorText || entry.fallbackAuthor || makerText;
        if (author) {
            item.author = author;
        }
        const uniqueCategories = [...new Set(categories)];
        if (uniqueCategories.length > 0) {
            item.category = uniqueCategories;
        }

        return item;
    });

    if (!cached) {
        throw new Error(`Failed to fetch MGS product: ${entry.link}`);
    }

    return cached;
}

async function handler(ctx: Context): Promise<Data> {
    const search = ctx.req.param('search') || DEFAULT_SEARCH;
    const limit = getRouteLimit(ctx, 20);
    const url = `${SITE_URL}/search/cSearch.php?${search}`;

    const html = await ofetch<string>(url, {
        headers: REQUEST_HEADERS,
    });
    const $ = load(html);
    const docTitle = $('title').text().trim();
    const filterLabel = /^「([^」]+)」/.exec(docTitle)?.[1]?.trim();
    const breadcrumbLabel = $('#center_column > ul > li')
        .toArray()
        .map((el) => $(el).text().replaceAll(/\s+/g, ' ').trim())
        .findLast((text) => text && text !== '>' && text !== 'トップ' && text !== '単品動画' && !text.startsWith('検索結果を保存') && !text.startsWith('""'));
    const pageTitle = breadcrumbLabel || filterLabel || 'MGS動画';

    const entries: ListEntry[] = $('.product_list_item')
        .toArray()
        .slice(0, limit)
        .map((item): ListEntry | undefined => {
            const $item = $(item);
            const a = $item.find('a.title').first();
            const href = a.attr('href');
            if (!href) {
                return;
            }
            const src = $item.find('h5 > a > img').attr('src');
            return {
                title: a.text().trim(),
                link: new URL(href, SITE_URL).href,
                fallbackCover: src ? src.replace('pf_o2', 'pb_e') : undefined,
                fallbackAuthor: $item.find('a.actor_name').text().trim() || undefined,
            };
        })
        .filter((entry): entry is ListEntry => Boolean(entry));

    const items = await pMap(entries, (entry) => fetchProductDetail(entry), { concurrency: 5 });

    return {
        title: pageTitle,
        link: url,
        description: `${pageTitle} 作品更新`,
        language: 'ja',
        item: items,
    };
}
