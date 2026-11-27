-- Pulse Vision : X (Twitter) comme source, sans API officielle (2026-11-27).
--  - Nouveau type de source « x » : un compte X par source (handle dans url), modifiable dans Réglages.
--  - x_posts : derniers compteurs de chaque post (vues, likes, reposts, citations, réponses, favoris)
--    et score de popularité X calculé par la collecte (0..20).
--  - Popularité : chaque compte X compte à part, mais l'ensemble des comptes X est plafonné à 30 points ;
--    les comptes X sont des réactions, pas des rédactions.

alter table sources drop constraint if exists sources_kind_check;
alter table sources add constraint sources_kind_check
  check (kind in ('rss', 'arxiv', 'hn', 'reddit', 'github', 'hf_models', 'hf_papers', 'x'));

create table if not exists x_posts (
  tweet_id text primary key check (tweet_id ~ '^[0-9]{1,25}$'),
  source_id int not null references sources(id) on delete cascade,
  article_id bigint references articles(id) on delete cascade,
  posted_at timestamptz not null,
  views bigint check (views >= 0),
  likes int not null default 0 check (likes >= 0),
  reposts int not null default 0 check (reposts >= 0),
  quotes int not null default 0 check (quotes >= 0),
  replies int not null default 0 check (replies >= 0),
  bookmarks int not null default 0 check (bookmarks >= 0),
  score smallint not null default 0 check (score between 0 and 20),
  -- fx = FxTwitter, invite = lecture sans compte, compte = compte secondaire
  method text not null check (method in ('fx', 'invite', 'compte')),
  first_seen_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists x_posts_source_idx on x_posts (source_id, posted_at desc);
create index if not exists x_posts_article_idx on x_posts (article_id);
alter table x_posts enable row level security;

-- Popularité : même calcul que 0018, avec X en plus
create or replace function refresh_clusters(p_ids bigint[])
returns void
language sql
set search_path = public
as $$
  with per_platform as (
    select a.cluster_id,
           -- Chaque compte X est une plateforme distincte : plusieurs comptes qui en parlent, c'est un signal
           case when s.kind = 'x' then 'x:' || s.id else source_publisher(s.kind, s.url, s.id) end as platform,
           max(case when s.kind in ('hn', 'reddit')
                    then least(20, 6 * (log(1 + greatest(coalesce(m.points, 0), 0)) + 0.6 * log(1 + greatest(coalesce(m.comments, 0), 0))))
                    -- X : la collecte range dans points le score du post (portée, diffusion, écart à l'habitude du compte)
                    when s.kind = 'x' then least(20, greatest(coalesce(m.points, 0), 0))
                    else 0 end) as engagement,
           min(a.published_at) as published,
           max(least(now(), coalesce(a.published_at, a.first_seen_at))) as latest,
           max(m.last_seen_at) as seen,
           bool_and(s.kind in ('hn', 'reddit', 'x')) as discussion_only,
           bool_and(s.kind = 'x') as is_x
    from articles a
    join mentions m on m.article_id = a.id
    join sources s on s.id = m.source_id
    where a.cluster_id = any(p_ids)
    group by a.cluster_id, 2
  ), agg as (
    select cluster_id, count(*) as n,
           coalesce(sum(engagement) filter (where not is_x), 0)
             -- Tous les comptes X ensemble : au plus 30 points, +3 par compte de plus qui en parle
             + least(30, coalesce(sum(engagement) filter (where is_x), 0)
                         + 3 * greatest(0, count(*) filter (where is_x and engagement > 0) - 1)) as engagement,
           greatest(1, count(*) filter (where not discussion_only)) as editors,
           min(published) as published, max(latest) as latest, max(seen) as seen
    from per_platform group by cluster_id
  )
  update clusters c set
    source_count = agg.n,
    popularity = least(100, round(25 * ln(1 + agg.editors) / ln(2) + agg.engagement))::smallint,
    published_at = agg.published,
    latest_at = coalesce(agg.latest, c.first_seen_at),
    last_seen_at = greatest(c.last_seen_at, agg.seen)
  from agg
  where c.id = agg.cluster_id;

  delete from clusters c
  where c.id = any(p_ids)
    and not exists (select 1 from articles a where a.cluster_id = c.id);
$$;
revoke execute on function refresh_clusters(bigint[]) from public, anon, authenticated;
grant execute on function refresh_clusters(bigint[]) to service_role;

-- Comptes X choisis avec Codex le 2026-11-27 (93 de base + 30 astuces, actus et francophones)
insert into sources (name, kind, url, reliability, default_category, needs_ai_filter) values
  ('X · OpenAI', 'x', 'OpenAI', 5, 'llm', false),
  ('X · Anthropic', 'x', 'AnthropicAI', 5, 'llm', false),
  ('X · Google DeepMind', 'x', 'GoogleDeepMind', 5, 'llm', false),
  ('X · Google AI', 'x', 'GoogleAI', 5, 'llm', false),
  ('X · AI at Meta', 'x', 'AIatMeta', 5, 'llm', false),
  ('X · Mistral AI', 'x', 'MistralAI', 5, 'llm', false),
  ('X · SpaceX Super Intelligence (ex-xAI)', 'x', 'SpaceXSI', 5, 'llm', false),
  ('X · DeepSeek', 'x', 'deepseek_ai', 5, 'llm', false),
  ('X · Qwen', 'x', 'Alibaba_Qwen', 5, 'llm', false),
  ('X · Kimi / Moonshot AI', 'x', 'Kimi_Moonshot', 5, 'llm', false),
  ('X · Z.ai', 'x', 'Zai_org', 5, 'llm', false),
  ('X · Microsoft Research', 'x', 'MSFTResearch', 5, 'llm', false),
  ('X · Microsoft AI', 'x', 'MicrosoftAI', 5, 'llm', false),
  ('X · Cohere', 'x', 'cohere', 5, 'llm', false),
  ('X · Thinking Machines Lab', 'x', 'thinkymachines', 5, 'llm', false),
  ('X · AI21 Labs', 'x', 'AI21Labs', 5, 'llm', false),
  ('X · MiniMax', 'x', 'MiniMax_AI', 5, 'llm', false),
  ('X · StepFun', 'x', 'StepFun_ai', 5, 'llm', false),
  ('X · Tencent Hunyuan', 'x', 'TencentHunyuan', 5, 'llm', false),
  ('X · Black Forest Labs', 'x', 'bfl_ai', 5, 'llm', false),
  ('X · World Labs', 'x', 'theworldlabs', 5, 'llm', false),
  ('X · Sakana AI', 'x', 'SakanaAILabs', 5, 'llm', false),
  ('X · Ai2', 'x', 'allen_ai', 5, 'llm', false),
  ('X · Nous Research', 'x', 'NousResearch', 5, 'llm', false),
  ('X · LightOn', 'x', 'LightOnIO', 5, 'llm', false),
  ('X · NVIDIA AI', 'x', 'NVIDIAAI', 4, 'business', false),
  ('X · Together AI', 'x', 'togethercompute', 4, 'business', false),
  ('X · Scale AI', 'x', 'scale_AI', 4, 'business', false),
  ('X · SemiAnalysis', 'x', 'SemiAnalysis_', 4, 'business', false),
  ('X · Hugging Face', 'x', 'huggingface', 5, 'outils', false),
  ('X · Perplexity', 'x', 'perplexity_ai', 5, 'outils', false),
  ('X · Runway', 'x', 'runwayml', 5, 'outils', false),
  ('X · Midjourney', 'x', 'midjourney', 5, 'outils', false),
  ('X · ElevenLabs', 'x', 'ElevenLabs', 5, 'outils', false),
  ('X · Cursor', 'x', 'cursor_ai', 5, 'outils', false),
  ('X · Replit', 'x', 'Replit', 5, 'outils', false),
  ('X · LangChain', 'x', 'LangChain', 5, 'outils', false),
  ('X · OpenRouter', 'x', 'OpenRouter', 5, 'outils', false),
  ('X · Claude', 'x', 'claudeai', 5, 'outils', false),
  ('X · OpenAI Developers', 'x', 'OpenAIDevs', 5, 'outils', false),
  ('X · Google AI Studio', 'x', 'GoogleAIStudio', 5, 'outils', false),
  ('X · Kling AI', 'x', 'Kling_ai', 5, 'outils', false),
  ('X · OpenClaw', 'x', 'openclaw', 5, 'outils', false),
  ('X · vLLM', 'x', 'vllm_project', 5, 'outils', false),
  ('X · Figure', 'x', 'figure_robot', 5, 'robotique', false),
  ('X · Tesla Optimus', 'x', 'Tesla_Optimus', 5, 'robotique', false),
  ('X · Boston Dynamics', 'x', 'BostonDynamics', 5, 'robotique', false),
  ('X · Unitree Robotics', 'x', 'UnitreeRobotics', 5, 'robotique', false),
  ('X · Physical Intelligence', 'x', 'physical_int', 5, 'robotique', false),
  ('X · Skild AI', 'x', 'SkildAI', 5, 'robotique', false),
  ('X · Sam Altman', 'x', 'sama', 4, null, false),
  ('X · Greg Brockman', 'x', 'gdb', 4, null, false),
  ('X · Demis Hassabis', 'x', 'demishassabis', 4, null, false),
  ('X · Dario Amodei', 'x', 'DarioAmodei', 4, null, false),
  ('X · Mustafa Suleyman', 'x', 'mustafasuleyman', 4, null, false),
  ('X · Jeff Dean', 'x', 'JeffDean', 4, null, false),
  ('X · Clément Delangue', 'x', 'ClementDelangue', 4, null, false),
  ('X · Jack Clark', 'x', 'jackclarkSF', 4, null, false),
  ('X · Alexandr Wang', 'x', 'alexandr_wang', 4, null, false),
  ('X · David Ha', 'x', 'hardmaru', 4, null, false),
  ('X · Arthur Mensch', 'x', 'arthurmensch', 4, null, false),
  ('X · Andrej Karpathy', 'x', 'karpathy', 4, 'recherche', false),
  ('X · Fei-Fei Li', 'x', 'drfeifei', 4, 'recherche', false),
  ('X · Jim Fan', 'x', 'DrJimFan', 4, 'recherche', false),
  ('X · Sebastian Raschka', 'x', 'rasbt', 4, 'recherche', false),
  ('X · Jeremy Howard', 'x', 'jeremyphoward', 4, 'recherche', false),
  ('X · François Chollet', 'x', 'fchollet', 4, 'recherche', false),
  ('X · Noam Brown', 'x', 'polynoamial', 4, 'recherche', false),
  ('X · Jason Wei', 'x', '_jasonwei', 4, 'recherche', false),
  ('X · Teknium', 'x', 'Teknium', 4, 'recherche', false),
  ('X · Nathan Lambert', 'x', 'natolambert', 4, 'recherche', false),
  ('X · Yann LeCun', 'x', 'ylecun', 4, 'recherche', true),
  ('X · Inria', 'x', 'Inria', 4, 'recherche', true),
  ('X · Ethan Mollick', 'x', 'emollick', 3, null, false),
  ('X · Simon Willison', 'x', 'simonw', 3, null, false),
  ('X · Shawn Wang (swyx)', 'x', 'swyx', 3, null, false),
  ('X · Logan Kilpatrick', 'x', 'OfficialLoganK', 3, null, false),
  ('X · AK', 'x', '_akhaliq', 3, null, false),
  ('X · Merve Noyan', 'x', 'mervenoyann', 3, null, false),
  ('X · TestingCatalog', 'x', 'testingcatalog', 3, null, false),
  ('X · Tibor Blaho', 'x', 'btibor91', 3, null, false),
  ('X · Andrew Curran', 'x', 'AndrewCurran_', 3, null, false),
  ('X · The Rundown AI', 'x', 'TheRundownAI', 3, null, false),
  ('X · Actu IA', 'x', 'ActuIAFr', 3, null, false),
  ('X · Jimmy Apples (rumeurs)', 'x', 'apples_jimmy', 2, null, false),
  ('X · Artificial Analysis', 'x', 'ArtificialAnlys', 4, 'llm', false),
  ('X · Arena (ex-LMArena)', 'x', 'arena', 4, 'llm', false),
  ('X · Epoch AI', 'x', 'EpochAIResearch', 4, 'llm', false),
  ('X · METR', 'x', 'METR_Evals', 4, 'llm', false),
  ('X · ARC Prize', 'x', 'arcprize', 4, 'llm', false),
  ('X · The Information', 'x', 'theinformation', 4, 'business', true),
  ('X · Shirin Ghaffary (Bloomberg)', 'x', 'shiringhaffary', 4, 'business', true),
  ('X · Numerama', 'x', 'Numerama', 3, null, true),
  ('X · Boris Cherny', 'x', 'bcherny', 3, 'outils', false),
  ('X · Alex Albert', 'x', 'alexalbert__', 3, 'outils', false),
  ('X · Addy Osmani', 'x', 'addyosmani', 3, 'outils', false),
  ('X · Thariq', 'x', 'trq212', 3, 'outils', false),
  ('X · Ben Tossell', 'x', 'bentossell', 3, 'outils', false),
  ('X · Chase Lean', 'x', 'chaseleantj', 3, 'outils', false),
  ('X · Jason Liu', 'x', 'jxnlco', 3, 'outils', false),
  ('X · Harrison Chase', 'x', 'hwchase17', 3, 'outils', false),
  ('X · Riley Goodside', 'x', 'goodside', 3, 'outils', false),
  ('X · Josh Woodward', 'x', 'joshwoodward', 3, 'outils', false),
  ('X · Sebastian Buzdugan', 'x', 'sebuzdugan', 2, 'outils', false),
  ('X · God of Prompt', 'x', 'godofprompt', 2, 'outils', false),
  ('X · Meer', 'x', 'Meer_AIIT', 2, 'outils', false),
  ('X · Tom Dörr', 'x', 'tom_doerr', 2, 'outils', false),
  ('X · Ashutosh Shrivastava', 'x', 'ai_for_success', 3, null, false),
  ('X · Rohan Paul', 'x', 'rohanpaul_ai', 3, null, false),
  ('X · Elvis Saravia', 'x', 'omarsar0', 3, null, false),
  ('X · Lisan al Gaib', 'x', 'scaling01', 3, null, false),
  ('X · Mark Kretschmann', 'x', 'mark_k', 3, null, false),
  ('X · Matt Wolfe', 'x', 'mreflow', 3, null, false),
  ('X · Superintelligence', 'x', 'getsuperintel', 2, null, false),
  ('X · ThursdAI', 'x', 'thursdai_pod', 2, null, false),
  ('X · Lorenzo Thione', 'x', 'thione', 2, null, false),
  ('X · Intelligence artificielle · actualité IA', 'x', 'actu_ia', 2, null, false),
  ('X · Vision IA', 'x', 'vision_ia', 2, null, false),
  ('X · Gregory Beyrouti', 'x', 'g_beyrouti', 2, null, false),
  ('X · Quentin Tousart', 'x', 'quentin_t', 2, null, false),
  ('X · Léo · ChatSEO', 'x', 'iziatask', 2, null, false),
  ('X · Loïc Frissard', 'x', 'lfrissard', 2, null, false),
  ('X · Pierre', 'x', 'pgllmt', 2, null, false)
on conflict (kind, url) do nothing;
