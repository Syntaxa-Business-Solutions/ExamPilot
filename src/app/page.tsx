import { connection } from "next/server";
import StudyApp from "./study-app";

export default async function Page() {
  await connection();
  return <StudyApp />;
}
