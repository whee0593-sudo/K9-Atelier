import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { groomingVideoPath, groomingVideos, getGroomingVideo } from "./grooming-videos";
import sitemap from "../app/sitemap";

test("each selected film has its own public watch route and media files", () => {
  const paths = new Set(sitemap().map(({ url }) => url));
  assert.equal(groomingVideos.length, 3);
  for (const film of groomingVideos) {
    assert.equal(getGroomingVideo(film.slug), film);
    assert.ok(paths.has(`https://k9atelier.com${groomingVideoPath(film.slug)}`));
    for (const file of [film.file, film.thumbnail]) {
      const local = join(process.cwd(), "public", file);
      assert.ok(existsSync(local), local);
      assert.ok(statSync(local).size > 0);
    }
    assert.ok(statSync(join(process.cwd(), "public", film.file)).size < 12_000_000);
  }
  assert.equal(getGroomingVideo("missing"), undefined);
});
