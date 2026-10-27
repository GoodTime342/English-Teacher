import { useCallback, useEffect, useState } from 'react'
import type { Backend } from './backend'
import { shortAgo } from './highlight'
import { useI18n } from './i18n'
import NewsReader from './NewsReader'
import { LEVELS, type NewsCard, type NewsTopic, type Settings, type User } from './types'

const MINUTES = [0, 3, 6] as const

/** Bilingual reading: the newest articles from the news feeds, by the topics you like, each with its reading level, minutes and how many
 *  words in it are worth adding. Open one to read it side by side with its Vietnamese. */
export default function News({ backend, user, open, setOpen, onSetting, onAddOwn }: { backend: Backend; user: User; open: number | null; setOpen: (id: number | null) => void; onSetting: (patch: Partial<Settings>) => void; onAddOwn: (word: string) => void }) {
  const { t, lang, locale } = useI18n()
  const [topics, setTopics] = useState<NewsTopic[]>([])
  const [liked, setLiked] = useState<{ id: string; opens: number }[]>([]) // topics they keep opening and have not chosen
  const mine = user.settings.news_topics ?? []
  const [levels, setLevels] = useState<string[]>([])
  const [maxMinutes, setMaxMinutes] = useState<(typeof MINUTES)[number]>(0)
  const [items, setItems] = useState<NewsCard[] | null>(null)
  const [more, setMore] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => { backend.newsTopics().then(setTopics, () => undefined) }, [backend])
  const chosen = mine.join(',')
  useEffect(() => { backend.newsLiked().then(setLiked, () => undefined) }, [backend, chosen, open])

  const load = useCallback(
    (offset = 0) =>
      backend.news({ topics: mine.length ? undefined : 'all', levels, maxMinutes, offset }).then(
        (r) => {
          setFailed(false)
          setItems((cur) => (offset ? [...(cur ?? []), ...r.items] : r.items))
          setMore(r.more)
          setRefreshing(r.refreshing)
        },
        () => setFailed(true),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [backend, mine.join(','), levels.join(','), maxMinutes],
  )
  useEffect(() => { setItems(null); load() }, [load])
  // while the server is still gathering the news, look again
  useEffect(() => {
    if (!refreshing) return
    const every = window.setInterval(() => load(), 5000)
    return () => window.clearInterval(every)
  }, [refreshing, load])

  const toggleTopic = (id: string) => onSetting({ news_topics: mine.includes(id) ? mine.filter((x) => x !== id) : [...mine, id] })
  const toggleLevel = (l: string) => setLevels((cur) => (cur.includes(l) ? cur.filter((x) => x !== l) : [...cur, l]))
  const topicName = (id: string) => { const x = topics.find((y) => y.id === id); return x ? (lang === 'vi' ? x.vi : x.en) : id }

  if (open !== null) return <NewsReader backend={backend} id={open} onAddOwn={onAddOwn} onBack={() => (setOpen(null), load())} />

  const chip = (on: boolean) => ({ cursor: 'pointer', padding: '6px 12px', borderRadius: 999, border: 0, font: '500 13px var(--font-body)', color: on ? 'var(--color-accent)' : 'inherit', background: 'transparent', boxShadow: on ? 'inset 0 0 0 1.5px var(--color-accent)' : 'inset 0 0 0 1px var(--color-divider)' }) as const

  return (
    <div data-news style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <h6 style={{ color: 'var(--color-accent)', margin: '0 0 8px' }}>{t('news.kicker')}</h6>
        <h1 style={{ margin: 0 }}>{t('news.title')}</h1>
        <p style={{ color: 'var(--color-neutral-400)', maxWidth: 600, margin: '8px 0 0' }}>{t('news.intro')}</p>
      </div>

      <div className="card elev-sm" style={{ padding: 14, gap: 12 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ fontSize: 13, fontWeight: 500 }}>{t('news.myTopics')} <span className="card-meta">{mine.length ? '' : t('news.allTopics')}</span></div>
          <div role="group" aria-label={t('news.myTopics')} style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {topics.map((x) => <button key={x.id} type="button" data-topic={x.id} aria-pressed={mine.includes(x.id)} onClick={() => toggleTopic(x.id)} style={chip(mine.includes(x.id))}>{lang === 'vi' ? x.vi : x.en}</button>)}
            {mine.length > 0 && <button type="button" className="btn btn-ghost" data-topics-clear onClick={() => onSetting({ news_topics: [] })} style={{ padding: '4px 10px' }}>{t('news.clearTopics')}</button>}
          </div>
        </div>
        {liked.length > 0 && (
          <div data-liked style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className="card-meta">{t('news.liked')}</span>
            {liked.map((x) => <button key={x.id} type="button" className="btn btn-secondary" data-liked-add={x.id} onClick={() => toggleTopic(x.id)} title={t('news.likedOpens', { n: x.opens })} style={{ padding: '4px 12px' }}><i className="ph ph-plus" />{topicName(x.id)}</button>)}
          </div>
        )}
        <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 500 }}>{t('news.level')}</div>
            <div role="group" aria-label={t('news.level')} style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {LEVELS.map((l) => <button key={l} type="button" data-level={l} aria-pressed={levels.includes(l)} onClick={() => toggleLevel(l)} style={chip(levels.includes(l))}>{l}{l === user.level ? ' ★' : ''}</button>)}
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 500 }}>{t('news.time')}</div>
            <div role="group" aria-label={t('news.time')} style={{ display: 'flex', gap: 6 }}>
              {MINUTES.map((m) => <button key={m} type="button" data-minutes={m} aria-pressed={maxMinutes === m} onClick={() => setMaxMinutes(m)} style={chip(maxMinutes === m)}>{m === 0 ? t('news.anyTime') : t('news.upTo', { n: m })}</button>)}
            </div>
          </div>
        </div>
      </div>

      {failed && <div role="alert" style={{ color: 'var(--color-danger)', fontSize: 13 }}>{t('news.failed')} <button className="btn btn-ghost" onClick={() => load()}>{t('common.tryAgain')}</button></div>}
      {!items && !failed && <p style={{ color: 'var(--color-neutral-400)' }}>{t('common.loading')}</p>}
      {items && items.length === 0 && (
        <div data-news-empty className="card-meta">{refreshing ? t('news.gathering') : mine.length || levels.length || maxMinutes ? t('news.nothing') : t('news.none')}</div>
      )}
      <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))' }}>
        {items?.map((a) => (
          <button key={a.id} type="button" className="card elev-sm hovercard" data-article={a.id} data-kind={a.kind} onClick={() => setOpen(a.id)} style={{ padding: 0, textAlign: 'left', gap: 0, overflow: 'hidden', cursor: 'pointer', border: 0, color: 'inherit', justifyContent: 'flex-start' }}>
            {a.image && <img src={a.image} alt="" loading="lazy" referrerPolicy="no-referrer" style={{ width: '100%', height: 130, objectFit: 'cover' }} />}
            <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <span className="tag tag-neutral" data-card-level>{a.level}</span>
                <span className="card-meta" data-card-minutes>{t('news.min', { n: a.minutes })}</span>
                {a.new_words > 0 && <span className="tag tag-accent" data-card-new>{t('news.newWords', { n: a.new_words })}</span>}
                {a.kind === 'brief' && !a.has_body && <span className="card-meta" data-card-brief>{t('news.brief')}</span>}
              </div>
              <div style={{ fontSize: 16, fontWeight: 500, lineHeight: 1.3 }}>{lang === 'vi' && a.title_vi ? a.title_vi : a.title}</div>
              <div className="card-meta" style={{ lineHeight: 1.4, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{a.summary}</div>
              <div className="card-meta" style={{ fontSize: 11 }}>{a.source_name} · {topicName(a.topic)} · {shortAgo(a.published_at, Date.now(), locale)}</div>
            </div>
          </button>
        ))}
      </div>
      {more && <div><button className="btn btn-secondary" data-news-more onClick={() => load(items?.length ?? 0)}>{t('news.more')}</button></div>}
    </div>
  )
}
