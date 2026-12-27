import type { DataItem, Route } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { load } from 'cheerio';
import { parseDate } from '@/utils/parse-date';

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

const STUDIO_NAME_MAP: Record<string, string> = {
    'madonna-av.com': 'Madonna',
    'moodyz.com': 'MOODYZ',
    's1s1s1.com': 'S1',
    'ideapocket.com': 'IdeaPocket',
    'attackers.net': 'Attackers',
    'av-e-body.com': 'E-BODY',
    'kawaiikawaii.jp': 'kawaii*',
    'premium-beauty.com': 'PREMIUM',
    'fitch-av.com': 'Fitch',
    'wanz-factory.com': 'WANZ FACTORY',
    'tameikegoro.jp': '溜池ゴロー',
    'honnaka.jp': '本中',
    'dasdas.jp': 'ダスッ！',
    'muku.tv': '無垢',
    'miman.jp': '未満',
    'rookie-av.jp': 'ROOKIE',
    'oppai-av.com': 'OPPAI',
    'mvg.jp': 'MVG',
    'bi-av.com': '美',
    'v-av.com': 'V',
    'muteki-av.com': 'MUTEKI',
    'kira-kira-av.com': 'kira☆kira',
    'befreebe.com': 'BeFree',
    'av-opera.com': 'OPERA',
};

function extractFeedTitle($: ReturnType<typeof load>, url: string): string {
    const rawTitle = $('title').first().text().trim();
    const parts = rawTitle.split('|').map((part) => part.trim());
    const leftPart = parts.length > 1 ? parts[0] : '';
    const rightPart = parts.length > 1 ? parts.slice(1).join(' | ') : rawTitle;

    const hostname = (url.split('/')[0] || '').replace(/^www\./i, '').toLowerCase();
    const mappedName = STUDIO_NAME_MAP[hostname];
    const bracketMatch = /【([^】]+)】/.exec(rightPart) ?? /【([^】]+)】/.exec(rawTitle);
    const studioName = mappedName || (bracketMatch?.[1] ?? hostname).replace(/\s*[（(][^）)]*[）)]\s*$/, '').trim() || hostname || 'Outvision Group';

    const isAllWorksPath = /\/works\/list\/(?:release|reserve)\/?$/i.test(url) || /\/works\/list\/?$/i.test(url) || !url.includes('/');
    const cleanedSub = leftPart.replace(/(?:該当作品|の作品一覧|作品一覧)$/, '').trim();
    const isGenericSub = !cleanedSub || /^(?:発売作品|予約作品|新作|作品一覧|トップ|TOP)$/i.test(cleanedSub);

    if (isAllWorksPath || isGenericSub) {
        return studioName;
    }

    return `${studioName} | ${cleanedSub}`;
}

export const route: Route = {
    path: '/:url',
    name: 'Outvision Group 集团厂商 作品更新',
    url: 'zh.wikipedia.org/wiki/CA集團',
    maintainers: ['trojanyao'],
    example: '/outvision-group/madonna-av.com_works_list_release',
    parameters: { url: '对应作品页的 URL 路径' },
    description: 'Outvision Group 集团厂商 作品更新',
    categories: ['multimedia'],
    features: {
        requireConfig: false,
        requirePuppeteer: false,
        antiCrawler: false,
        supportBT: false,
        supportPodcast: false,
        supportScihub: false,
    },
    handler: async (ctx) => {
        let { url } = ctx.req.param();

        url = url.replaceAll('_', '/');

        const response = await ofetch(`https://${url}`);
        const $ = load(response);

        // Favicon
        const favicon = $('link[rel="shortcut icon"]').attr('href');

        const list: DataItem[] = $('body > main > section > div.p-search .item')
            .toArray()
            .map((item) => {
                const foundItem = $(item);

                const title = foundItem.find('div > a.img.hover > div > p').first().text();
                const link = foundItem.find('div > a.img.hover').first().attr('href');

                return {
                    title: title ?? '',
                    link: link ?? '',
                };
            });

        const items = await Promise.all(
            list.map((item) =>
                cache.tryGet(`outvision-group:v2:${item.link ?? ''}`, async () => {
                    const response = await ofetch(item.link ?? '');
                    const $ = load(response);

                    // Date
                    const releaseDateTh = $('div.th').filter((_index, th) => $(th).text().trim() === '発売日');
                    const releaseDateTd = releaseDateTh.next('div.td').text().trim();
                    const pubDate = releaseDateTd?.replace('年', '-')?.replace('月', '-')?.replace('日', '');
                    const pubDateHTML = `<p>【発売日】${releaseDateTd}</p>`;

                    // Actress
                    const actressTh = $('div.th').filter((_index, th) => $(th).text().trim() === '女優');
                    const actress = actressTh
                        .next('div.td')
                        .find('.item')
                        .toArray()
                        .map((act) => $(act).text().trim())
                        .join(' ');
                    const actressHTML = `<p>【女優】${actress}</p>`;

                    // Images: first image as cover, remaining as 2-column centered grid
                    const headImgs = [
                        ...new Set(
                            $('img.swiper-lazy')
                                .toArray()
                                .map((el) => $(el).attr('data-src')?.trim())
                                .filter((src): src is string => Boolean(src))
                        ),
                    ];
                    const [coverUrl, ...galleryImgs] = headImgs;
                    const coverHTML = coverUrl ? `<p><img src="${coverUrl}" /></p>` : '';
                    const galleryHTML = galleryImgs.length > 0 ? renderTwoColumnGrid(galleryImgs) : '';

                    item.pubDate = parseDate(pubDate) ?? null;
                    item.description = `${pubDateHTML}${actressHTML}${coverHTML}${galleryHTML}`;

                    return item;
                })
            )
        );
        const validItems = items.filter((i): i is DataItem => i !== null);

        const feedTitle = extractFeedTitle($, url);

        return {
            // 源标题
            title: feedTitle,
            // 源链接
            link: `https://${url}`,
            description: feedTitle,
            logo: favicon,
            icon: favicon,
            language: 'ja',
            allowEmpty: true,
            item: validItems,
        };
    },
};
