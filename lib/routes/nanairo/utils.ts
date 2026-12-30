import { load } from 'cheerio';
import type { Context } from 'hono';
import pMap from 'p-map';

import type { DataItem } from '@/types';
import cache from '@/utils/cache';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';
import timezone from '@/utils/timezone';

export const SITE_URL = 'https://nanairo.co';

export interface NanairoListVideo {
    id: number | string;
    subject?: string;
    caption?: string;
    thumbnailUrl?: string;
    clipUrl?: string;
}

interface ClipSource {
    type?: string;
    src?: string;
}

interface EntityLink {
    name: string;
    url?: string;
}

export function getLimit(ctx: Context, defaultLimit = 20): number {
    const requested = Number.parseInt(ctx.req.query('limit') ?? '', 10);
    return requested > 0 ? requested : defaultLimit;
}

function normalizeUrl(url?: string): string | undefined {
    const trimmed = url?.trim();
    if (!trimmed) {
        return undefined;
    }
    if (trimmed.startsWith('//')) {
        return `https:${trimmed}`;
    }
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
        return trimmed;
    }
    return `${SITE_URL}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
}

function extractBgUrl(style?: string): string | undefined {
    if (!style) {
        return undefined;
    }
    const match = /url\(\s*['"]?([^'")]+)['"]?\s*\)/i.exec(style);
    return match?.[1]?.trim();
}

function pickClipUrl(rawJson?: string): string | undefined {
    if (!rawJson) {
        return undefined;
    }
    try {
        const parsed = JSON.parse(rawJson) as ClipSource[];
        if (!Array.isArray(parsed) || parsed.length === 0) {
            return undefined;
        }
        const mp4 = parsed.find((source) => source?.src && (source.type === 'video/mp4' || source.src.endsWith('.mp4')));
        const picked = mp4?.src || parsed.find((source) => source?.src)?.src;
        return normalizeUrl(picked);
    } catch {
        return undefined;
    }
}

function renderInfoTable(rows: Array<{ label: string; value: string }>): string {
    if (rows.length === 0) {
        return '';
    }
    const body = rows.map((row) => `<tr><td dir="rtl" align="right" nowrap style="text-align:right;white-space:nowrap;">${row.label}</td><td>&nbsp;&nbsp;&nbsp;</td><td>${row.value}</td></tr>`).join('');
    return `<table><tbody>${body}</tbody></table>`;
}

function formatLinks(entities: EntityLink[]): string {
    return entities.map((entity) => (entity.url ? `<a href="${entity.url}">${entity.name}</a>` : entity.name)).join(' ');
}

export function extractVideosFromHtml(html: string, limit: number): { pageTitle: string; videos: NanairoListVideo[] } {
    const $ = load(html);
    const pageTitle = $('h1.subject').first().text().trim() || $('title').first().text().split('|')[0]?.trim() || '';
    const seen = new Set<string>();
    const videos: NanairoListVideo[] = [];

    $('.nn-card.card-video').each((_, el) => {
        if (videos.length >= limit) {
            return;
        }
        const $card = $(el);
        const $thumb = $card.find('a.thumbnail').first();
        const href = $thumb.attr('href') || $card.find('a[href*="/videos/"]').first().attr('href');
        const match = href ? /\/[a-z-]+\/videos\/(\d+)(?:[/?#]|$)/i.exec(href) : null;
        const id = $thumb.attr('data-video-id')?.trim() || match?.[1];
        if (!id || seen.has(id)) {
            return;
        }
        seen.add(id);
        videos.push({
            id,
            subject: $card.find('h4.subject a').first().text().trim() || undefined,
            caption: $card.find('p.caption').first().text().trim() || undefined,
            thumbnailUrl: $thumb.attr('data-thumbnail-url')?.trim() || undefined,
            clipUrl: pickClipUrl($thumb.attr('data-video-clip-sources')),
        });
    });

    if (videos.length === 0) {
        $('a[href*="/videos/"]').each((_, el) => {
            if (videos.length >= limit) {
                return;
            }
            const href = $(el).attr('href');
            const match = href ? /\/[a-z-]+\/videos\/(\d+)(?:[/?#]|$)/i.exec(href) : null;
            if (!match?.[1] || seen.has(match[1])) {
                return;
            }
            seen.add(match[1]);
            videos.push({ id: match[1] });
        });
    }

    return { pageTitle, videos };
}

export async function fetchVideoDetail(id: string, fallback?: { subject?: string; caption?: string; thumbnailUrl?: string; clipUrl?: string }): Promise<DataItem> {
    const link = `${SITE_URL}/ja/videos/${id}`;

    const cached = await cache.tryGet(`nanairo:video:v3:${id}`, async () => {
        const html = await ofetch<string>(link, {
            headers: {
                Accept: 'text/html',
            },
        });
        const $ = load(html);

        const subject = $('h1.subject').first().text().trim() || fallback?.subject?.trim() || id;
        const caption = $('h2.caption').first().text().trim() || fallback?.caption?.trim() || '';
        const title = caption && !subject.includes(caption) ? `${subject} ${caption}` : subject;

        const coverUrl = normalizeUrl(extractBgUrl($('#nn-video-picture').attr('style'))) || normalizeUrl(extractBgUrl($('.background-cover-image').first().attr('style'))) || normalizeUrl(fallback?.thumbnailUrl);

        const mainCasts: EntityLink[] = [];
        const supportingCasts: EntityLink[] = [];
        const labels: EntityLink[] = [];

        $('.video-overview .nn-column').each((_, colEl) => {
            let currentSection = '';
            $(colEl)
                .children()
                .each((_, childEl) => {
                    const $child = $(childEl);
                    if ($child.is('h2.section-title')) {
                        currentSection = $child.text().trim();
                        return;
                    }
                    if ($child.is('.nn-card')) {
                        const $a = $child.find('a').first();
                        const name = $a.find('.subject').first().text().trim() || $child.find('.subject').first().text().trim();
                        if (!name) {
                            return;
                        }
                        const entity: EntityLink = {
                            name,
                            url: normalizeUrl($a.attr('href')),
                        };
                        switch (currentSection) {
                            case 'メインキャスト':
                                mainCasts.push(entity);
                                break;
                            case 'サポーティングキャスト':
                                supportingCasts.push(entity);
                                break;
                            case 'レーベル':
                                labels.push(entity);
                                break;
                            default:
                                break;
                        }
                    }
                });
        });

        const datasheet = new Map<string, string>();
        $('.nn-tbl-datasheet tr').each((_, trEl) => {
            const label = $(trEl).find('th').first().text().trim();
            const value = $(trEl).find('td').first().text().replaceAll(/\s+/g, ' ').trim();
            if (label && value) {
                datasheet.set(label, value);
            }
        });

        const infoRows: Array<{ label: string; value: string }> = [];
        if (mainCasts.length > 0) {
            infoRows.push({ label: 'メインキャスト', value: formatLinks(mainCasts) });
        }
        if (supportingCasts.length > 0) {
            infoRows.push({ label: 'サポーティングキャスト', value: formatLinks(supportingCasts) });
        }
        if (labels.length > 0) {
            infoRows.push({ label: 'レーベル', value: formatLinks(labels) });
        }
        for (const key of ['再生時間', '公開日', '限定公開終了日']) {
            const value = datasheet.get(key);
            if (value) {
                infoRows.push({ label: key, value });
            }
        }

        const item: DataItem = {
            title,
            link,
            guid: `nanairo:video:${id}`,
        };

        const pubDateRaw = datasheet.get('公開日');
        if (pubDateRaw) {
            const parsed = parseDate(pubDateRaw, 'YYYY/MM/DD');
            if (parsed) {
                item.pubDate = timezone(parsed, +9);
            }
        }

        const authors = mainCasts.length > 0 ? mainCasts : labels;
        if (authors.length > 0) {
            item.author = authors;
        }

        const categories = [...new Set(labels.map((label) => label.name).filter(Boolean))];
        if (categories.length > 0) {
            item.category = categories;
        }

        return {
            item,
            infoHtml: renderInfoTable(infoRows),
            coverUrl,
        };
    });

    if (!cached) {
        throw new Error(`Failed to fetch nanairo video: ${id}`);
    }

    const descriptionParts: string[] = [];
    if (cached.infoHtml) {
        descriptionParts.push(cached.infoHtml);
    }
    if (fallback?.clipUrl) {
        const posterAttr = cached.coverUrl ? ` poster="${cached.coverUrl}"` : '';
        descriptionParts.push(`<p><video controls preload="none"${posterAttr} src="${fallback.clipUrl}"></video></p>`);
    } else if (cached.coverUrl) {
        descriptionParts.push(`<p><img src="${cached.coverUrl}" /></p>`);
    }

    return {
        ...cached.item,
        description: descriptionParts.join(''),
    };
}

export function buildVideoItems(entries: NanairoListVideo[], limit: number): Promise<DataItem[]> {
    return pMap(
        entries.slice(0, limit),
        (entry) =>
            fetchVideoDetail(String(entry.id), {
                subject: entry.subject,
                caption: entry.caption,
                thumbnailUrl: entry.thumbnailUrl,
                clipUrl: entry.clipUrl,
            }),
        { concurrency: 5 }
    );
}
