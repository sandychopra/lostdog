-- Data-only: the cat color and collar color picklists moved to sentence case
-- with " & " and "/" spacing (shared/constants/colorNames.ts), and
-- "Orange / Orange Tabby" became "Orange/buff tabby". Rewrite stored values
-- that match a picklist entry ignoring case and spacing to its new spelling.
-- Values typed outside the picklists are left alone.
--
-- Match key: lowercase, trimmed, whitespace collapsed, no spaces around & or /.

UPDATE "cat" c
SET "color_pattern" = v.canonical
FROM (VALUES
  ('black', 'Black'),
  ('black&white', 'Black & white'),
  ('brown tabby', 'Brown tabby'),
  ('brown tabby&white', 'Brown tabby & white'),
  ('calico', 'Calico'),
  ('dilute calico', 'Dilute calico'),
  ('dilute tortie', 'Dilute tortie'),
  ('gray', 'Gray'),
  ('gray&white', 'Gray & white'),
  ('gray tabby', 'Gray tabby'),
  ('gray tabby&white', 'Gray tabby & white'),
  ('gray tuxedo', 'Gray tuxedo'),
  ('orange tabby&white', 'Orange tabby & white'),
  ('orange/buff tabby', 'Orange/buff tabby'),
  ('orange/orange tabby', 'Orange/buff tabby'),
  ('seal point', 'Seal point'),
  ('siamese', 'Siamese'),
  ('silver tabby', 'Silver tabby'),
  ('tortie&white', 'Tortie & white'),
  ('tortoiseshell', 'Tortoiseshell'),
  ('tuxedo', 'Tuxedo'),
  ('white', 'White')
) AS v(key, canonical)
WHERE lower(regexp_replace(regexp_replace(trim(c."color_pattern"), '\s+', ' ', 'g'), '\s*([&/])\s*', '\1', 'g')) = v.key
  AND c."color_pattern" <> v.canonical;

UPDATE "cat" c
SET "collar_color" = v.canonical
FROM (VALUES
  ('black', 'Black'),
  ('blue', 'Blue'),
  ('green', 'Green'),
  ('light blue', 'Light blue'),
  ('orange', 'Orange'),
  ('pink', 'Pink'),
  ('purple', 'Purple'),
  ('red', 'Red'),
  ('white', 'White'),
  ('yellow', 'Yellow')
) AS v(key, canonical)
WHERE lower(regexp_replace(regexp_replace(trim(c."collar_color"), '\s+', ' ', 'g'), '\s*([&/])\s*', '\1', 'g')) = v.key
  AND c."collar_color" <> v.canonical;
