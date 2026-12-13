import {
  BrowserIcon,
  ChatTeardropTextIcon,
  DotsThreeCircleIcon,
  DownloadSimpleIcon,
  FileCodeIcon,
  FingerprintIcon,
  GearSixIcon,
  GraduationCapIcon,
  HardDrivesIcon,
  HeadCircuitIcon,
  LinkBreakIcon,
  ListMagnifyingGlassIcon,
  MagnifyingGlassIcon,
  ScanIcon,
  ShieldWarningIcon,
  TreeStructureIcon,
  type Icon,
} from '@phosphor-icons/react'

const purposeIcons: Record<string, Icon> = {
  ai_answer: ChatTeardropTextIcon,
  ai_search: MagnifyingGlassIcon,
  ai_training: GraduationCapIcon,
  ai_other: HeadCircuitIcon,
  search_index: ListMagnifyingGlassIcon,
  crawler: TreeStructureIcon,
  fetcher: DownloadSimpleIcon,
  automation: GearSixIcon,
}

const reasonIcons: Record<string, Icon> = {
  user_agent: FingerprintIcon,
  headless_browser: BrowserIcon,
  suspicious_headers: FileCodeIcon,
  probe_path: ScanIcon,
  referrer_spam: LinkBreakIcon,
  datacenter_ip: HardDrivesIcon,
}

export default function BotCategoryIcon({
  dimension,
  name,
}: {
  dimension: 'purposes' | 'reasons'
  name: string
}) {
  const icons = dimension === 'purposes' ? purposeIcons : reasonIcons
  const fallback =
    dimension === 'purposes' ? DotsThreeCircleIcon : ShieldWarningIcon
  const Glyph = Object.hasOwn(icons, name) ? icons[name] : fallback

  return <Glyph aria-hidden className='size-5' />
}
