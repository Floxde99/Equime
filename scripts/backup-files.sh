#!/usr/bin/env bash
# Contrôle partagé par le producteur et la vérification de restauration.
# Le second argument est un répertoire privé déjà créé par l'appelant.
validate_upload_archive() {
  local archive="$1" scratch="$2" member entry
  tar -tzf "$archive" > "$scratch/members" || return 1
  tar -tvzf "$archive" > "$scratch/types" || return 1
  # Certains outils tar acceptent un gzip trop court comme une liste vide.
  # Le producteur archive toujours au moins la racine ./, même sans upload.
  if [ ! -s "$scratch/members" ] || [ ! -s "$scratch/types" ]; then
    echo "L'archive de fichiers ne contient aucune entrée exploitable." >&2
    return 1
  fi
  while IFS= read -r member; do
    if [ "$member" = . ] || [ "$member" = ./ ]; then continue; fi
    if [[ ! "$member" =~ ^\./[A-Za-z0-9_./-]+/?$ ]] ||
       [[ "$member" == *'//'* || "/${member#./}/" == *'/../'* || "/${member#./}/" == *'/./'* ]]; then
      echo "Chemin de fichier non pris en charge dans la sauvegarde." >&2
      return 1
    fi
  done < "$scratch/members"
  while IFS= read -r entry; do
    if [[ "${entry:0:1}" != '-' && "${entry:0:1}" != d ]]; then
      echo "Type de fichier non pris en charge dans la sauvegarde." >&2
      return 1
    fi
  done < "$scratch/types"
}
