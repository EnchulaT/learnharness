import { currentTimeBudget } from "@/src/server";

export const dynamic = "force-dynamic";

/** Camino propio: the current study-limit budget for the UI (warning banner, rest screen). */
export async function GET() {
	return Response.json(currentTimeBudget());
}
