-- Pulse Vision : sources en langues étrangères (2026-11-28).
-- Emmanuel ajoute des sources japonaises, chinoises, coréennes, allemandes… qu'il ne sait pas lire.
-- Règle d'affichage (son choix) : ces news sont montrées en ANGLAIS par défaut (traduction IA),
-- la bascule habituelle passe au français, et le texte d'origine n'est jamais montré ; un drapeau
-- avec info-bulle dit la langue. Les sources anglaises et françaises ne changent pas.
--
-- sources.lang : langue d'une source étrangère (BCP 47 court : ja, zh, zh-TW, ko, de, pt-BR…).
-- NULL = anglais ou français, rien à traduire.
-- clusters.title_en / summary_en : traduction anglaise écrite par la notation.
-- clusters.lang : langue de l'article principal au moment de la notation.

alter table public.sources add column if not exists lang text
  check (lang is null or lang ~ '^[a-z]{2}(-[A-Z]{2})?$');
alter table public.clusters add column if not exists lang text
  check (lang is null or lang ~ '^[a-z]{2}(-[A-Z]{2})?$');
alter table public.clusters add column if not exists title_en text check (title_en is null or length(title_en) between 1 and 300);
alter table public.clusters add column if not exists summary_en text check (summary_en is null or length(summary_en) between 1 and 2000);

-- Langue de l'article principal d'une news, comme le site le choisit : la rédaction la plus fiable
-- (la plus ancienne à fiabilité égale) ; pour un post X seul, le premier compte.
create or replace function public._cluster_lang(p_id bigint)
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select s.lang from public.articles a
       join public.mentions m on m.article_id = a.id
       join public.sources s on s.id = m.source_id
      where a.cluster_id = p_id and s.kind <> 'x' and nullif(trim(a.title), '') is not null
      order by s.reliability desc, a.id
      limit 1),
    (select s.lang from public.articles a
       join public.mentions m on m.article_id = a.id
       join public.sources s on s.id = m.source_id
      where a.cluster_id = p_id and not exists (
        select 1 from public.mentions m2 join public.sources s2 on s2.id = m2.source_id
         join public.articles a2 on a2.id = m2.article_id
        where a2.cluster_id = p_id and s2.kind <> 'x')
      order by a.id
      limit 1)
  )
$$;
revoke execute on function public._cluster_lang(bigint) from public, anon, authenticated;

-- Pour un lot réservé : la langue de chaque news étrangère ({"id": "ja", …}). Le script de
-- réservation s'en sert pour demander la traduction et raccourcir le texte lu (le japonais ou le
-- chinois coûte plus de jetons à lire).
create or replace function public.scoring_langs(p_token text, p_batch uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public._check_scorer(p_token);
  return coalesce((
    select jsonb_object_agg(c.id::text, l.lang)
    from public.clusters c
    cross join lateral (select public._cluster_lang(c.id) as lang) l
    where c.score_batch = p_batch and c.scored_at is null and l.lang is not null
  ), '{}'::jsonb);
end;
$$;
revoke execute on function public.scoring_langs(text, uuid) from public, authenticated;
grant execute on function public.scoring_langs(text, uuid) to anon;

-- Traductions anglaises d'un lot, envoyées juste avant scoring_apply (qui, lui, ne change pas).
-- Seules les news de ce lot encore non notées sont acceptées.
create or replace function public.scoring_apply_en(p_token text, p_batch uuid, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r jsonb;
  v_ok int := 0;
  v_ids jsonb := '[]'::jsonb;
  v_rows int;
  v_lang text;
  v_rejected jsonb := '[]'::jsonb;
begin
  perform public._check_scorer(p_token);
  if jsonb_typeof(p_items) <> 'array' then
    raise exception 'les traductions doivent être un tableau JSON';
  end if;
  for r in select * from jsonb_array_elements(p_items) loop
    begin
      if jsonb_typeof(r) is distinct from 'object' or jsonb_typeof(r->'id') is distinct from 'number' then
        raise exception 'id manquant ou non numérique';
      end if;
      -- « is distinct from » : une clé absente donne NULL, qui doit être refusé
      if jsonb_typeof(r->'title_en') is distinct from 'string' or length(trim(r->>'title_en')) = 0 or length(r->>'title_en') > 300 then
        raise exception 'title_en invalide';
      end if;
      if jsonb_typeof(r->'summary_en') is distinct from 'string' or length(trim(r->>'summary_en')) = 0 or length(r->>'summary_en') > 2000 then
        raise exception 'summary_en invalide';
      end if;
      v_lang := public._cluster_lang((r->>'id')::bigint);
      if v_lang is null then
        raise exception 'id % : pas une news en langue étrangère', r->>'id';
      end if;
      update public.clusters set
        title_en = trim(r->>'title_en'),
        summary_en = trim(r->>'summary_en'),
        lang = v_lang
      where id = (r->>'id')::bigint and score_batch = p_batch and scored_at is null;
      get diagnostics v_rows = row_count;
      if v_rows = 0 then
        raise exception 'id % absent de ce lot ou déjà noté', r->>'id';
      end if;
      v_ok := v_ok + 1;
      v_ids := v_ids || to_jsonb((r->>'id')::bigint);
    exception when others then
      if sqlstate = '28000' then raise; end if;
      v_rejected := v_rejected || jsonb_build_object('item', left(r::text, 120), 'error', sqlerrm);
    end;
  end loop;
  -- ids : les traductions acceptées. Le script ne note pas les autres news étrangères : elles restent
  -- dans le lot et reviennent au passage suivant, plutôt que d'être notées sans traduction.
  return jsonb_build_object('translated', v_ok, 'ids', v_ids, 'rejected', v_rejected);
end;
$$;
revoke execute on function public.scoring_apply_en(text, uuid, jsonb) from public, authenticated;
grant execute on function public.scoring_apply_en(text, uuid, jsonb) to anon;

-- Les sources étrangères validées par Emmanuel le 2026-11-28 (feuille « Sources étrangères candidates » :
-- tous les « Recommandé » et « Pourquoi pas »), vérifiées depuis les serveurs GitHub. Les sites coréens
-- (403 depuis GitHub), heise KI, Robot Start, Ledge.ai, 36Kr… passent par Google News. Les médias en
-- anglais (Pandaily, TechNode, DigiTimes, Inc42) et les comptes X qui écrivent en anglais n'ont pas de langue.
insert into public.sources (kind, name, url, reliability, default_category, needs_ai_filter, lang)
select v.kind, v.name, v.url, v.reliability, v.cat, v.filt, v.lang
from (values
  ('rss', 'ITmedia AI+', 'https://rss.itmedia.co.jp/rss/2.0/aiplus.xml', 4, null, false, 'ja'),
  ('rss', '@IT', 'https://rss.itmedia.co.jp/rss/2.0/ait.xml', 3, null, true, 'ja'),
  ('rss', 'GIGAZINE', 'https://gigazine.net/news/rss_2.0/', 3, null, true, 'ja'),
  ('rss', 'Publickey', 'https://www.publickey1.jp/atom.xml', 3, null, true, 'ja'),
  ('rss', 'Nikkei xTECH', 'https://xtech.nikkei.com/rss/index.rdf', 4, null, true, 'ja'),
  ('rss', 'Hatena IT populaire', 'https://b.hatena.ne.jp/hotentry/it.rss', 2, null, true, 'ja'),
  ('rss', 'Sakana AI', 'https://sakana.ai/feed.xml', 3, null, true, 'ja'),
  ('rss', 'MONOist robotique', 'https://rss.itmedia.co.jp/rss/2.0/monoist.xml', 3, 'robotique', true, 'ja'),
  ('rss', '量子位 QbitAI', 'https://www.qbitai.com/feed', 4, null, true, 'zh'),
  ('rss', 'InfoQ Chine', 'https://www.infoq.cn/feed', 3, null, true, 'zh'),
  ('rss', '爱范儿 ifanr', 'https://www.ifanr.com/feed', 3, null, true, 'zh'),
  ('rss', 'IT之家 ITHome', 'https://www.ithome.com/rss/', 3, null, true, 'zh'),
  ('rss', '雷锋网 Leiphone', 'https://www.leiphone.com/feed', 3, null, true, 'zh'),
  ('rss', '钛媒体 TMTPost', 'https://www.tmtpost.com/rss', 3, 'business', true, 'zh'),
  ('rss', 'cnBeta', 'https://www.cnbeta.com.tw/backend.php', 3, null, true, 'zh'),
  ('rss', 'Solidot', 'https://www.solidot.org/index.rss', 3, null, true, 'zh'),
  ('rss', 'OSChina', 'https://www.oschina.net/news/rss', 3, null, true, 'zh'),
  ('rss', 'Pandaily (EN)', 'https://pandaily.com/feed/', 3, 'business', true, null),
  ('rss', 'TechNode (EN)', 'https://technode.com/feed/', 3, 'business', true, null),
  ('rss', 'iThome Taïwan', 'https://www.ithome.com.tw/rss', 3, null, true, 'zh-TW'),
  ('rss', 'DigiTimes Asia (EN)', 'https://www.digitimes.com/rss/daily.xml', 4, 'business', true, null),
  ('rss', '지디넷코리아 ZDNet Korea', 'https://feeds.feedburner.com/zdkorea', 3, null, true, 'ko'),
  ('rss', 'GeekNews', 'https://news.hada.io/rss/news', 2, null, true, 'ko'),
  ('rss', 't3n KI', 'https://t3n.de/tag/kuenstliche-intelligenz/rss.xml', 4, null, true, 'de'),
  ('rss', 'golem.de', 'https://rss.golem.de/rss.php?feed=RSS2.0', 3, null, true, 'de'),
  ('rss', 'Spiegel Netzwelt', 'https://www.spiegel.de/netzwelt/index.rss', 4, null, true, 'de'),
  ('rss', 'netzpolitik.org', 'https://netzpolitik.org/feed/', 3, 'regulation', true, 'de'),
  ('rss', 'Computerwoche', 'https://www.computerwoche.de/feed/', 3, null, true, 'de'),
  ('rss', 'Basic Thinking', 'https://www.basicthinking.de/blog/feed/', 3, null, true, 'de'),
  ('rss', 'Inc42 (EN)', 'https://inc42.com/feed/', 3, 'business', true, null),
  ('rss', 'Xataka', 'https://www.xataka.com/feedburner.xml', 3, null, true, 'es'),
  ('rss', 'AI4Business', 'https://www.ai4business.it/feed/', 3, null, false, 'it'),
  ('rss', 'Olhar Digital', 'https://olhardigital.com.br/feed/', 3, null, true, 'pt-BR'),
  ('rss', 'Habr IA', 'https://habr.com/ru/rss/hubs/artificial_intelligence/articles/', 2, null, true, 'ru'),
  ('rss', 'Geektime', 'https://www.geektime.co.il/feed/', 3, 'business', true, 'he'),
  ('rss', 'PyTorchKR', 'https://discuss.pytorch.kr/latest.rss', 2, null, false, 'ko'),
  ('rss', 'Robotics Institute Germany', 'https://robotics-institute-germany.de/de/feed/', 3, null, true, 'de'),
  ('rss', 'VnExpress Sci-Tech', 'https://vnexpress.net/rss/khoa-hoc-cong-nghe.rss', 3, null, true, 'vi'),
  ('rss', 'GenK', 'https://genk.vn/rss/home.rss', 3, null, true, 'vi'),
  ('rss', 'AI타임스 (via Google News)', 'https://news.google.com/rss/search?q=site%3Aaitimes.com+when%3A3d&hl=ko&gl=KR&ceid=KR:ko', 4, null, false, 'ko'),
  ('rss', '인공지능신문 (via Google News)', 'https://news.google.com/rss/search?q=site%3Aaitimes.kr+when%3A3d&hl=ko&gl=KR&ceid=KR:ko', 3, null, false, 'ko'),
  ('rss', '로봇신문 (via Google News)', 'https://news.google.com/rss/search?q=site%3Airobotnews.com+when%3A3d&hl=ko&gl=KR&ceid=KR:ko', 3, 'robotique', false, 'ko'),
  ('rss', 'ETNews IA (via Google News)', 'https://news.google.com/rss/search?q=site%3Aetnews.com+%EC%9D%B8%EA%B3%B5%EC%A7%80%EB%8A%A5+OR+AI+when%3A3d&hl=ko&gl=KR&ceid=KR:ko', 4, null, false, 'ko'),
  ('rss', 'The AI (via Google News)', 'https://news.google.com/rss/search?q=site%3Anewstheai.com+when%3A3d&hl=ko&gl=KR&ceid=KR:ko', 3, null, true, 'ko'),
  ('rss', 'Digital Daily IA (via Google News)', 'https://news.google.com/rss/search?q=site%3Addaily.co.kr+AI+when%3A3d&hl=ko&gl=KR&ceid=KR:ko', 3, null, false, 'ko'),
  ('rss', 'Google News Corée IA', 'https://news.google.com/rss/search?q=%EC%9D%B8%EA%B3%B5%EC%A7%80%EB%8A%A5+OR+%EC%83%9D%EC%84%B1%ED%98%95AI+OR+%ED%9C%B4%EB%A8%B8%EB%85%B8%EC%9D%B4%EB%93%9C+when%3A1d&hl=ko&gl=KR&ceid=KR:ko', 2, null, false, 'ko'),
  ('rss', 'heise KI (via Google News)', 'https://news.google.com/rss/search?q=site%3Aheise.de+KI+when%3A3d&hl=de&gl=DE&ceid=DE:de', 4, null, false, 'de'),
  ('rss', 'Robotik und Produktion (via Google News)', 'https://news.google.com/rss/search?q=site%3Arobotik-produktion.de+when%3A7d&hl=de&gl=DE&ceid=DE:de', 3, 'robotique', false, 'de'),
  ('rss', 'Robot Start (via Google News)', 'https://news.google.com/rss/search?q=site%3Arobotstart.info+when%3A7d&hl=ja&gl=JP&ceid=JP:ja', 3, 'robotique', false, 'ja'),
  ('rss', 'Ledge.ai (via Google News)', 'https://news.google.com/rss/search?q=site%3Aledge.ai+when%3A7d&hl=ja&gl=JP&ceid=JP:ja', 3, null, false, 'ja'),
  ('rss', '36Kr IA (via Google News)', 'https://news.google.com/rss/search?q=site%3A36kr.com+AI+OR+%E5%A4%A7%E6%A8%A1%E5%9E%8B+OR+%E6%9C%BA%E5%99%A8%E4%BA%BA+when%3A3d&hl=zh-CN&gl=CN&ceid=CN:zh-Hans', 4, 'business', false, 'zh'),
  ('rss', 'Google News Chine IA', 'https://news.google.com/rss/search?q=%E5%A4%A7%E6%A8%A1%E5%9E%8B+OR+%E4%BA%BA%E5%B7%A5%E6%99%BA%E8%83%BD+OR+%E5%85%B7%E8%BA%AB%E6%99%BA%E8%83%BD+when%3A1d&hl=zh-CN&gl=CN&ceid=CN:zh-Hans', 2, null, false, 'zh'),
  ('rss', 'Bnext (via Google News)', 'https://news.google.com/rss/search?q=site%3Abnext.com.tw+AI+when%3A7d&hl=zh-TW&gl=TW&ceid=TW:zh-Hant', 3, 'business', false, 'zh-TW'),
  ('rss', 'Google News Japon IA', 'https://news.google.com/rss/search?q=%E7%94%9F%E6%88%90AI+OR+%E4%BA%BA%E5%B7%A5%E7%9F%A5%E8%83%BD+OR+%E3%83%92%E3%83%A5%E3%83%BC%E3%83%9E%E3%83%8E%E3%82%A4%E3%83%89+when%3A1d&hl=ja&gl=JP&ceid=JP:ja', 2, null, false, 'ja'),
  ('x', 'X · ITmedia AI+', 'itm_aiplus', 3, null, false, 'ja'),
  ('x', 'X · Robot Start', 'robotstart', 3, 'robotique', true, 'ja'),
  ('x', 'X · npaka', 'npaka123', 3, null, true, 'ja'),
  ('x', 'X · Masahiro Chaen', 'masahirochaen', 3, null, true, 'ja'),
  ('x', 'X · ChatGPT研究所', 'ctgptlb', 3, null, true, 'ja'),
  ('x', 'X · Okanohara', 'hillbig', 3, null, true, 'ja'),
  ('x', 'X · Yutaka Matsuo', 'ymatsuo', 3, null, false, 'ja'),
  ('x', 'X · umiyuki', 'umiyuki_ai', 3, null, true, 'ja'),
  ('x', 'X · Preferred Networks', 'PreferredNet', 3, null, true, null),
  ('x', 'X · Kosuke', 'kosuke_agos', 3, null, true, 'ja'),
  ('x', 'X · 机器之心', 'jiqizhixin', 3, null, true, 'zh'),
  ('x', 'X · 歸藏', 'op7418', 3, null, true, 'zh'),
  ('x', 'X · 宝玉', 'dotey', 3, null, true, 'zh'),
  ('x', 'X · 向阳乔木', 'vista8', 3, null, true, 'zh'),
  ('x', 'X · Gorden Sun', 'Gorden_Sun', 3, null, true, 'zh'),
  ('x', 'X · 小互', 'xiaohu', 3, null, true, 'zh'),
  ('x', 'X · 铁锤人', 'lxfater', 3, null, false, 'zh'),
  ('x', 'X · 橘子', 'oran_ge', 3, null, true, 'zh'),
  ('x', 'X · Zhihu Frontier', 'ZhihuFrontier', 3, null, true, null),
  ('x', 'X · Poe Zhao', 'poezhao0605', 3, null, true, null),
  ('x', 'X · Kevin Xu', 'kevinsxu', 3, null, true, null),
  ('x', 'X · Tphuang', 'tphuang', 3, null, true, null),
  ('x', 'X · GeekNews', 'GeekNewsHada', 3, null, true, 'ko'),
  ('x', 'X · LG AI Research', 'LG_AI_Research', 3, null, false, null),
  ('x', 'X · Upstage', 'UpstageAI', 3, null, true, null),
  ('x', 'X · Aleph Alpha', 'Aleph__Alpha', 3, null, true, null),
  ('x', 'X · DeepL', 'DeepLcom', 3, null, true, null),
  ('x', 'X · Neura Robotics', 'NEURARobotics', 3, 'robotique', false, null),
  ('x', 'X · Analytics India Mag', 'AnalyticsIndiaM', 3, null, true, null),
  ('x', 'X · Nikhil Pahwa', 'nixxin', 3, null, true, null),
  ('x', 'X · Nandan Nilekani', 'NandanNilekani', 3, null, true, null),
  ('x', 'X · AgiBot', 'AGIBOTofficial', 3, 'robotique', false, null)
) as v(kind, name, url, reliability, cat, filt, lang)
where not exists (select 1 from public.sources s where s.kind = v.kind and lower(s.url) = lower(v.url));
