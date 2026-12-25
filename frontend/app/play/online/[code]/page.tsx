import OnlineGameScreen from "@/app/components/OnlineGameScreen";

export default async function OnlineRoomPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  return <OnlineGameScreen code={code ?? ""} />;
}