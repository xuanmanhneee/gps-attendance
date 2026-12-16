import { RosterImport } from '../components/users/RosterImport';
import { ScrollArea } from '../components/layout/ScrollArea';
import { toast } from 'react-toastify';

import { TagsPanel } from '../components/tags/TagsPanel';
import { useTagAssignment } from '../hooks/useTagAssignment';
import { useTags } from '../hooks/useTags';

const TagsPage = () => {
  const tagsState = useTags();
  const assignmentState = useTagAssignment();

  return (
    <ScrollArea className="px-4 py-5 sm:px-6">
      <RosterImport
        tags={tagsState.tags}
        reload={
          assignmentState.selectedTag ? assignmentState.reload : undefined
        }
      />
      <TagsPanel
        tagsState={tagsState}
        assignmentState={assignmentState}
        onToastSuccess={(message) => toast.success(message)}
      />
    </ScrollArea>
  );
};

export default TagsPage;
