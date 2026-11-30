-- Posts X : liens du post cité (provenance « quoted »), gardés à part des liens du post lui-même.
-- Ils servent, après ceux du post, à rattacher le post à la news qu'il commente (collect.ts).
-- Les liens courts (ft.trib.al, spr.ly, thein.fo, t.co…) sont désormais résolus avant d'être gardés.
-- Pas de nouvelle table : les droits existants de service_role sur x_posts couvrent la colonne.
alter table x_posts
  add column if not exists quoted_links text[] not null default '{}';
