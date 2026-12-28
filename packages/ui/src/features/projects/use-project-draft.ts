import { useState } from 'react';
import { useFolderSuggestions } from '../files/directory-picker/use-folder-suggestions';
import { folderName } from './folder-name';
import { useRepository } from './RepositoryFields';

/** What the person has filled in. A repository or folder names the project until they type a name. */
export function useProjectDraft(workerId: string) {
  const [typed, setName] = useState('');
  const [folders, setFolders] = useState<string[]>([]);
  const [cloning, setCloning] = useState(false);
  const [asked, ask] = useState('');
  const suggestions = useFolderSuggestions(workerId, asked);
  const repository = useRepository(suggestions.projects);
  const [named, setNamed] = useState(false);
  const name = cloning && !named ? repository.name : typed;
  function type(text: string) {
    setName(text);
    setNamed(!!text.trim() || (cloning && !!repository.name));
    ask(folders.length || cloning ? '' : text.trim());
  }
  function choose(path: string) {
    type(folderName(path));
    setFolders([path]);
    ask('');
  }
  function link(paths: string[]) {
    const added = paths.find((path) => !folders.includes(path));
    if (added && !name.trim()) setName(folderName(added));
    if (added) setCloning(false);
    setFolders(paths);
    ask('');
  }
  function toggleClone() {
    setCloning(!cloning);
    ask('');
  }
  const missing = !name.trim()
    ? cloning && !repository.url
      ? 'Paste a repository’s address first'
      : 'Give the project a name first'
    : cloning && !(repository.url && repository.folder.trim())
      ? 'Say which repository, and where it goes'
      : undefined;
  return {
    name,
    type,
    folders,
    setFolders,
    choose,
    link,
    cloning,
    toggleClone,
    repository,
    suggestions,
    asked,
    missing,
  };
}
