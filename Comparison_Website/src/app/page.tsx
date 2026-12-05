import { getVoter } from "@/lib/auth";
import Arena from "./Arena";
import Login from "./Login";

export const dynamic = "force-dynamic";

export default async function Home() {
  const voter = await getVoter();
  return voter ? <Arena voter={voter} /> : <Login />;
}
