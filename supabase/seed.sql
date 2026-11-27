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

insert into sources (name, kind, url, reliability, default_category, needs_ai_filter, config) values
  -- Blogs de labos et d'entreprises
  ('OpenAI',                'rss', 'https://openai.com/news/rss.xml', 5, 'llm', false, '{}'),
  ('Anthropic',             'rss', 'https://raw.githubusercontent.com/Olshansk/rss-feeds/main/feeds/feed_anthropic_news.xml', 5, 'llm', false, '{}'),
  ('Google DeepMind',       'rss', 'https://deepmind.google/blog/rss.xml', 5, 'recherche', false, '{}'),
  ('Google Research',       'rss', 'https://research.google/blog/rss/', 5, 'recherche', false, '{}'),
  ('Google AI (Keyword)',   'rss', 'https://blog.google/technology/ai/rss/', 4, 'outils', false, '{}'),
  ('Hugging Face Blog',     'rss', 'https://huggingface.co/blog/feed.xml', 5, 'llm', false, '{}'),
  ('Microsoft Research',    'rss', 'https://www.microsoft.com/en-us/research/feed/', 5, 'recherche', true, '{}'),
  ('NVIDIA Blog',           'rss', 'https://blogs.nvidia.com/feed/', 4, 'business', true, '{}'),
  ('NVIDIA Developer',      'rss', 'https://developer.nvidia.com/blog/feed', 4, 'outils', true, '{}'),
  ('Apple Machine Learning','rss', 'https://machinelearning.apple.com/rss.xml', 5, 'recherche', false, '{}'),
  ('AWS Machine Learning',  'rss', 'https://aws.amazon.com/blogs/machine-learning/feed/', 4, 'outils', false, '{}'),
  ('Berkeley AI Research',  'rss', 'https://bair.berkeley.edu/blog/feed.xml', 5, 'recherche', false, '{}'),
  -- Newsletters et blogs d'experts
  ('Import AI',             'rss', 'https://importai.substack.com/feed', 5, 'recherche', false, '{}'),
  ('Latent Space',          'rss', 'https://www.latent.space/feed', 4, 'llm', false, '{}'),
  ('Simon Willison',        'rss', 'https://simonwillison.net/atom/everything/', 5, 'outils', true, '{}'),
  ('Interconnects',         'rss', 'https://www.interconnects.ai/feed', 5, 'llm', false, '{}'),
  ('Ahead of AI',           'rss', 'https://magazine.sebastianraschka.com/feed', 5, 'recherche', false, '{}'),
  ('One Useful Thing',      'rss', 'https://www.oneusefulthing.org/feed', 4, 'outils', false, '{}'),
  ('Last Week in AI',       'rss', 'https://lastweekin.ai/feed', 4, 'llm', false, '{}'),
  ('The Gradient',          'rss', 'https://thegradient.pub/rss/', 4, 'recherche', false, '{}'),
  -- Médias tech
  ('MIT Technology Review', 'rss', 'https://www.technologyreview.com/topic/artificial-intelligence/feed', 5, null, false, '{}'),
  ('The Verge AI',          'rss', 'https://www.theverge.com/rss/ai-artificial-intelligence/index.xml', 4, null, false, '{}'),
  ('TechCrunch AI',         'rss', 'https://techcrunch.com/category/artificial-intelligence/feed/', 4, 'business', false, '{}'),
  ('Ars Technica AI',       'rss', 'https://arstechnica.com/ai/feed/', 4, null, false, '{}'),
  ('VentureBeat AI',        'rss', 'https://venturebeat.com/category/ai/feed/', 3, null, false, '{}'),
  ('Wired AI',              'rss', 'https://www.wired.com/feed/tag/ai/latest/rss', 4, null, false, '{}'),
  ('The Decoder',           'rss', 'https://the-decoder.com/feed/', 4, null, false, '{}'),
  ('IEEE Spectrum AI',      'rss', 'https://spectrum.ieee.org/feeds/topic/artificial-intelligence.rss', 5, null, false, '{}'),
  ('IEEE Spectrum Robotics','rss', 'https://spectrum.ieee.org/feeds/topic/robotics.rss', 5, 'robotique', false, '{}'),
  ('The Robot Report',      'rss', 'https://www.therobotreport.com/feed/', 4, 'robotique', false, '{}'),
  ('MarkTechPost',          'rss', 'https://www.marktechpost.com/feed/', 3, 'recherche', false, '{}'),
  ('SiliconANGLE AI',       'rss', 'https://siliconangle.com/category/ai/feed/', 3, 'business', false, '{}'),
  -- Médias français
  ('L''Usine Digitale IA',  'rss', 'https://www.usine-digitale.fr/intelligence-artificielle/rss', 4, null, false, '{}'),
  ('ActuIA',                'rss', 'https://www.actuia.com/feed/', 3, null, false, '{}'),
  ('Siècle Digital',        'rss', 'https://siecledigital.fr/feed/', 3, null, true, '{}'),
  ('Numerama',              'rss', 'https://www.numerama.com/feed/', 3, null, true, '{}'),
  -- arXiv (les plus récents de chaque catégorie)
  ('arXiv cs.CL',           'arxiv', 'cs.CL', 4, 'recherche', false, '{"max": 20}'),
  ('arXiv cs.AI',           'arxiv', 'cs.AI', 4, 'recherche', false, '{"max": 15}'),
  ('arXiv cs.LG',           'arxiv', 'cs.LG', 4, 'recherche', false, '{"max": 15}'),
  ('arXiv cs.RO',           'arxiv', 'cs.RO', 4, 'robotique', false, '{"max": 15}'),
  -- Hacker News
  ('Hacker News (une)',     'hn', 'front_page', 3, null, true, '{}'),
  ('Hacker News (IA, 50+ pts)', 'hn', 'recent', 3, null, true, '{"min_points": 50}'),
  -- Reddit
  ('r/MachineLearning',     'reddit', 'MachineLearning', 3, 'recherche', false, '{}'),
  ('r/LocalLLaMA',          'reddit', 'LocalLLaMA', 3, 'llm', false, '{}'),
  ('r/singularity',         'reddit', 'singularity', 2, null, false, '{}'),
  ('r/OpenAI',              'reddit', 'OpenAI', 2, 'llm', false, '{}'),
  ('r/ClaudeAI',            'reddit', 'ClaudeAI', 2, 'llm', false, '{}'),
  ('r/robotics',            'reddit', 'robotics', 3, 'robotique', false, '{}'),
  -- GitHub (dépôts récents qui montent, par sujet)
  ('GitHub · LLM',          'github', 'llm', 3, 'outils', false, '{}'),
  ('GitHub · Agents IA',    'github', 'ai-agents', 3, 'outils', false, '{}'),
  ('GitHub · Robotique',    'github', 'robotics', 3, 'robotique', false, '{}'),
  -- Hugging Face
  ('Hugging Face · modèles tendance', 'hf_models', 'trending', 4, 'llm', false, '{"limit": 20}'),
  ('Hugging Face · Daily Papers',     'hf_papers', 'daily', 4, 'recherche', false, '{}')
on conflict (kind, url) do nothing;
