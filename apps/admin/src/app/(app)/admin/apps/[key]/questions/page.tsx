"use client";

import { useParams, useSearchParams } from "next/navigation";
import { QuestionsList, SingleQuestion } from "@/components/apps/reviews/questions";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Apps → Reviews → Questions (or one question, from the new-question email). */
export default function AppQuestionsPage() {
  const { key } = useParams<{ key: string }>();
  const params = useSearchParams();
  if (key !== "reviews") return null;
  const one = params.get("question");
  if (one && UUID.test(one)) return <SingleQuestion id={one} />;
  return <QuestionsList />;
}
