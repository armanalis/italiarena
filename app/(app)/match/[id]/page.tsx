/** Active match — synced game loop with scoring, bots, audio, and haptics. */
import { getT } from "@/lib/i18n-server";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { MatchResultRecorder } from "@/components/match/match-result-recorder";
import { GameLoop } from "@/components/match/game-loop";
import { HowToPlay } from "@/components/how-to-play";
import { MatchHydrator } from "@/components/match/match-hydrator";
import { getMatchSession } from "@/app/(app)/matchmaking/actions";
import { isGuestUser, requireOnboardingComplete } from "@/lib/auth";
import { getPublicDisplayName } from "@/lib/display-name";
import { GHOST_PLAYER_NAME } from "@/lib/ghost";

type MatchPageProps = {
  params: Promise<{
    id: string;
  }>;
};

export default async function MatchPage({ params }: MatchPageProps) {
  const profile = await requireOnboardingComplete();
  const { id: sessionIdFromRoute } = await params;

  const result = await getMatchSession(sessionIdFromRoute);

  if (!result.success) {
    if (!result.retryable) redirect("/");
    const t = await getT();
    return (
      <main className="flex flex-1 items-center justify-center p-4">
        <div className="glass-panel max-w-md space-y-4 p-6 text-center">
          <p role="alert">{t(result.error)}</p>
          <form method="get" className="flex flex-wrap justify-center gap-2">
            <Button type="submit">{t("Try again")}</Button>
            <Button asChild variant="outline">
              <Link href="/">{t("Back to the Arena")}</Link>
            </Button>
          </form>
        </div>
      </main>
    );
  }

  const { sessionId, status, playlist, opponent, localPlayerRole } = result.data;

  // Only bounce waiting lobbies back to matchmaking. Completed / abandoned
  // sessions must stay on this route so players can review mistakes as long
  // as they want.
  if (status === "waiting") {
    redirect("/matchmaking");
  }

  const t = await getT();
  const isBotMatch = opponent?.isGhost ?? false;
  const localName = getPublicDisplayName(profile);
  const opponentName = isBotMatch
    ? GHOST_PLAYER_NAME
    : (opponent?.displayName ?? t("Waiting..."));
  const [playerAName, playerBName] =
    localPlayerRole === "a" ? [localName, opponentName] : [opponentName, localName];

  return (
    // seen: a live match is never interrupted and its clock never waits. The Arena home opens it the first time.
    <HowToPlay game="arena" seen buttonClassName="px-4 pt-4 sm:px-8">
      <MatchHydrator
        sessionId={sessionId}
        opponent={opponent}
        playlist={playlist}
      />
      <MatchResultRecorder />
      <GameLoop
        sessionId={sessionId}
        localUserId={profile.id}
        localPlayerRole={localPlayerRole}
        isBotMatch={isBotMatch}
        isGuest={isGuestUser(profile)}
        playerAName={playerAName}
        playerBName={playerBName}
        serverPlaylist={playlist}
      />
    </HowToPlay>
  );
}
