import {
  BrickWall,
  Droplets,
  Hammer,
  Layers,
  PaintRoller,
  Ruler,
  Shovel,
  Sparkles,
  SquareStack,
  ThermometerSnowflake,
  VolumeX,
  Waves,
  Wrench,
} from 'lucide-react';
import type { CategorySlug } from '../../shared/types';

interface CategoryIconProps {
  slug: CategorySlug | 'all';
  className?: string;
}

export function CategoryIcon({ slug, className = 'w-5 h-5' }: CategoryIconProps) {
  switch (slug) {
    case 'stroitelno-otdelochnyi-instrument':
      return <Hammer className={className} />;
    case 'zatirki-i-rasshivki':
      return <Sparkles className={className} />;
    case 'teploizolyatsiya':
      return <ThermometerSnowflake className={className} />;
    case 'malyarnyi-instrument':
      return <PaintRoller className={className} />;
    case 'krepezhnyi-instrument':
      return <Wrench className={className} />;
    case 'sadovyi-instrument':
      return <Shovel className={className} />;
    case 'profil-mayaki-ugolki':
      return <Ruler className={className} />;
    case 'klei-dlya-plitki':
      return <BrickWall className={className} />;
    case 'shtukaturnye-sukhie-smesi':
      return <Layers className={className} />;
    case 'gidroizolyatsiya':
      return <Droplets className={className} />;
    case 'shumoizolyatsiya-soundguard':
      return <VolumeX className={className} />;
    case 'shumoizolyatsiya-tehnosonus':
      return <Waves className={className} />;
    case 'sukhie-smesi-dlya-ustroystva-polov':
      return <SquareStack className={className} />;
    case 'shpatlevki':
      return <Layers className={className} />;
    case 'ekstrudirovannyi-penopolistirol':
      return <SquareStack className={className} />;
    default:
      return <Layers className={className} />;
  }
}
