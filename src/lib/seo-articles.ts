import { handStrippingArticle } from "./hand-stripping-article";

export const seoArticles = [handStrippingArticle];
export const getSeoArticle = (slug: string) => seoArticles.find((article) => article.slug === slug);
