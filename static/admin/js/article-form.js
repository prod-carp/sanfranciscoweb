export function articleToForm(article) {
  let category;
  try {
    category = JSON.parse(article.categories || "[]")[0] || "";
  } catch {
    category = article.categories || "";
  }
  let tags;
  try {
    tags = JSON.parse(article.tags || "[]");
  } catch {
    tags = [];
  }

  const [baseMonth, baseDay] = (article.base_date || "").split("/");
  return {
    id: article.id,
    revision: article.updated_at,
    title: article.title,
    subtitle: article.subtitle,
    category,
    tags,
    publicationDate: article.publication_date,
    content: article.content,
    imageSource: article.image_source || "upload",
    imageUrl: article.image_url,
    imageAlt: article.image_alt,
    imageKey: article.image_key,
    highlight: Number(article.highlight) === 1,
    highlightDays: article.highlight_days,
    recurring: Boolean(article.recurrence_type),
    recurringType: article.recurrence_type,
    baseMonth,
    baseDay,
    annualDaysBefore: article.start_date,
    annualDaysAfter: article.end_date,
    liturgicalType: article.liturgical_type,
    daysBefore: article.days_before,
    daysAfter: article.days_after,
    rejectionReason: article.rejection_reason
  };
}
