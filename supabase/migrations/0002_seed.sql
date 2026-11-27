-- Pulse Vision : catégories et sources de départ (à coller après schema.sql)
-- Tout est modifiable ensuite depuis la page Réglages du site.

insert into categories (slug, name, description, position) values
  ('llm',        'LLM et modèles',              'Sorties de modèles, benchmarks, open source, capacités', 10),
  ('recherche',  'Recherche IA',                'Papiers, nouvelles méthodes, résultats scientifiques', 20),
  ('robotique',  'Robotique et IA incarnée',    'Robots, humanoïdes, véhicules autonomes, IA physique', 30),
  ('outils',     'Outils et produits IA',       'Applications, agents, outils pour développeurs, mises à jour produit', 40),
  ('business',   'Business et financement',     'Levées de fonds, rachats, stratégie, marché, puces', 50),
  ('regulation', 'Régulation, éthique, sécurité','Lois, politique, sûreté de l''IA, sécurité, société', 60)
on conflict (slug) do nothing;

insert into sources (name, kind, url, reliability, default_category, needs_ai_filter, config, active) values
  -- Blogs de labos et d'entreprises
  ('OpenAI',                'rss', 'https://openai.com/news/rss.xml', 5, 'llm', false, '{}', true),
  -- Anthropic ne publie pas de flux officiel : flux généré par le dépôt public Olshansk/rss-feeds.
  ('Anthropic',             'rss', 'https://raw.githubusercontent.com/Olshansk/rss-feeds/main/feeds/feed_anthropic_news.xml', 5, 'llm', false, '{}', true),
  ('Google DeepMind',       'rss', 'https://deepmind.google/blog/rss.xml', 5, 'recherche', false, '{}', true),
  ('Google Research',       'rss', 'https://research.google/blog/rss/', 5, 'recherche', false, '{}', true),
  ('Google AI (Keyword)',   'rss', 'https://blog.google/technology/ai/rss/', 4, 'outils', false, '{}', true),
  ('Hugging Face Blog',     'rss', 'https://huggingface.co/blog/feed.xml', 5, 'llm', false, '{}', true),
  ('Microsoft Research',    'rss', 'https://www.microsoft.com/en-us/research/feed/', 5, 'recherche', true, '{}', true),
  ('NVIDIA Blog',           'rss', 'https://blogs.nvidia.com/feed/', 4, 'business', true, '{}', true),
  ('NVIDIA Developer',      'rss', 'https://developer.nvidia.com/blog/feed', 4, 'outils', true, '{}', true),
  ('Apple Machine Learning','rss', 'https://machinelearning.apple.com/rss.xml', 5, 'recherche', false, '{}', true),
  ('AWS Machine Learning',  'rss', 'https://aws.amazon.com/blogs/machine-learning/feed/', 4, 'outils', false, '{}', true),
  ('Berkeley AI Research',  'rss', 'https://bair.berkeley.edu/blog/feed.xml', 5, 'recherche', false, '{}', true),
  -- Newsletters et blogs d'experts
  ('Import AI',             'rss', 'https://importai.substack.com/feed', 5, 'recherche', false, '{}', true),
  ('Latent Space',          'rss', 'https://www.latent.space/feed', 4, 'llm', false, '{}', true),
  ('Simon Willison',        'rss', 'https://simonwillison.net/atom/everything/', 5, 'outils', true, '{}', true),
  ('Interconnects',         'rss', 'https://www.interconnects.ai/feed', 5, 'llm', false, '{}', true),
  ('Ahead of AI',           'rss', 'https://magazine.sebastianraschka.com/feed', 5, 'recherche', false, '{}', true),
  ('One Useful Thing',      'rss', 'https://www.oneusefulthing.org/feed', 4, 'outils', false, '{}', true),
  ('Last Week in AI',       'rss', 'https://lastweekin.ai/feed', 4, 'llm', false, '{}', true),
  ('The Gradient',          'rss', 'https://thegradient.pub/rss/', 4, 'recherche', false, '{}', true),
  -- Médias tech
  ('MIT Technology Review', 'rss', 'https://www.technologyreview.com/topic/artificial-intelligence/feed', 5, null, false, '{}', true),
  ('The Verge AI',          'rss', 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml', 4, null, false, '{}', true),
  ('TechCrunch AI',         'rss', 'https://techcrunch.com/category/artificial-intelligence/feed/', 4, 'business', false, '{}', true),
  ('Ars Technica AI',       'rss', 'https://arstechnica.com/ai/feed/', 4, null, false, '{}', true),
  -- VentureBeat bloque les robots (HTTP 429) : désactivé, à retester plus tard.
  ('VentureBeat AI',        'rss', 'https://venturebeat.com/category/ai/feed/', 3, null, false, '{}', false),
  ('Wired AI',              'rss', 'https://www.wired.com/feed/tag/ai/latest/rss', 4, null, false, '{}', true),
  ('The Decoder',           'rss', 'https://the-decoder.com/feed/', 4, null, false, '{}', true),
  ('IEEE Spectrum AI',      'rss', 'https://spectrum.ieee.org/feeds/topic/artificial-intelligence.rss', 5, null, false, '{}', true),
  ('IEEE Spectrum Robotics','rss', 'https://spectrum.ieee.org/feeds/topic/robotics.rss', 5, 'robotique', false, '{}', true),
  ('The Robot Report',      'rss', 'https://www.therobotreport.com/feed/', 4, 'robotique', false, '{}', true),
  ('MarkTechPost',          'rss', 'https://www.marktechpost.com/feed/', 3, 'recherche', false, '{}', true),
  ('SiliconANGLE AI',       'rss', 'https://siliconangle.com/category/ai/feed/', 3, 'business', false, '{}', true),
  -- Médias français
  ('L''Usine Digitale',     'rss', 'https://www.usine-digitale.fr/arc/outboundfeeds/rss/', 4, null, true, '{}', true),
  ('ActuIA',                'rss', 'https://www.actuia.com/feed/', 3, null, false, '{}', true),
  ('Siècle Digital',        'rss', 'https://siecledigital.fr/feed/', 3, null, true, '{}', true),
  ('Numerama',              'rss', 'https://www.numerama.com/feed/', 3, null, true, '{}', true),
  -- arXiv (les plus récents de chaque catégorie)
  ('arXiv cs.CL',           'arxiv', 'cs.CL', 4, 'recherche', false, '{"max": 100}', true),
  ('arXiv cs.AI',           'arxiv', 'cs.AI', 4, 'recherche', false, '{"max": 100}', true),
  ('arXiv cs.LG',           'arxiv', 'cs.LG', 4, 'recherche', false, '{"max": 100}', true),
  ('arXiv cs.RO',           'arxiv', 'cs.RO', 4, 'robotique', false, '{"max": 100}', true),
  -- Hacker News
  ('Hacker News (une)',     'hn', 'front_page', 3, null, true, '{}', true),
  ('Hacker News (IA, 50+ pts)', 'hn', 'recent', 3, null, true, '{"min_points": 50}', true),
  -- Reddit
  ('r/MachineLearning',     'reddit', 'MachineLearning', 3, 'recherche', false, '{}', true),
  ('r/LocalLLaMA',          'reddit', 'LocalLLaMA', 3, 'llm', false, '{}', true),
  ('r/singularity',         'reddit', 'singularity', 2, null, false, '{}', true),
  ('r/OpenAI',              'reddit', 'OpenAI', 2, 'llm', false, '{}', true),
  ('r/ClaudeAI',            'reddit', 'ClaudeAI', 2, 'llm', false, '{}', true),
  ('r/robotics',            'reddit', 'robotics', 3, 'robotique', false, '{}', true),
  -- GitHub (dépôts récents qui montent, par sujet)
  ('GitHub · LLM',          'github', 'llm', 3, 'outils', false, '{}', true),
  ('GitHub · Agents IA',    'github', 'ai-agents', 3, 'outils', false, '{}', true),
  ('GitHub · Robotique',    'github', 'robotics', 3, 'robotique', false, '{}', true),
  -- Hugging Face
  ('Hugging Face · modèles tendance', 'hf_models', 'trending', 4, 'llm', false, '{"limit": 20}', true),
  ('Hugging Face · Daily Papers',     'hf_papers', 'daily', 4, 'recherche', false, '{}', true)
on conflict (kind, url) do nothing;
