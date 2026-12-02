import { useEffect, useState } from "react";
import { Draft, getDraft } from "../daily-notes/api";
import { NoteCard } from "../daily-notes/NoteCard";
import { listProjects, Project } from "../projects/api";
import { Bone, Skeleton, SkeletonField, SkeletonLines } from "../feedback/Skeleton";

/** 보고서 편집 화면: 초안 하나를 NoteCard 한 장으로 연다(자동저장·복구·제출은 NoteCard). 남의 초안은 404로 "볼 수 없는 보고서"다. */
export function ReportEditPage({ noteId, userId }: { noteId: string; userId: string }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    getDraft(noteId).then((r) => setDraft(r.draft), () => setFailed(true));
    listProjects().then(setProjects, () => setProjects([])); // 배합표 불러오기 창이 쓴다
  }, [noteId]);

  return (
    <div className="page">
      {failed && <p>볼 수 없는 보고서예요. <a href="#/daily">목록으로</a></p>}
      {!draft && !failed && (
        <Skeleton className="note-card">
          <div>
            <Bone kind="label" short />
            <Bone kind="title" short />
          </div>
          <div className="panel form-groups">
            <SkeletonField />
            <SkeletonField />
            <SkeletonField />
            <SkeletonLines />
          </div>
        </Skeleton>
      )}
      {draft && <NoteCard initial={draft} userId={userId} projects={projects} />}
    </div>
  );
}
