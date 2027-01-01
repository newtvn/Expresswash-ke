/**
 * Every icon in the app and the finance portal comes from this file.
 *
 * The look is Apple's: thin, even lines with round ends. Apple's own SF Symbols may only be used
 * in apps for Apple devices, so the drawings are Ionicons' iOS outlines (MIT licence). The few
 * things Ionicons does not draw (a truck, a sofa) come from Lucide at the same line weight.
 *
 * Ionicons: Copyright (c) 2015-present Ionic (http://ionic.io/), MIT licence, https://github.com/ionic-team/ionicons
 */
import { forwardRef, type ForwardRefExoticComponent, type ReactNode, type RefAttributes } from 'react';
import {
  Truck as LucideTruck,
  Crown as LucideCrown,
  Percent as LucidePercent,
  Boxes as LucideBoxes,
  DollarSign as LucideDollarSign,
  ChevronsLeft as LucideChevronsLeft,
  ChevronsRight as LucideChevronsRight,
  Dot as LucideDot,
  GripVertical as LucideGripVertical,
  CalendarCheck as LucideCalendarCheck,
  Quote as LucideQuote,
  Armchair as LucideArmchair,
  Blinds as LucideBlinds,
  RectangleHorizontal as LucideRectangleHorizontal,
  Sofa as LucideSofa,
  PackageCheck as LucidePackageCheck,
  RotateCcw as LucideRotateCcw,
  FileUp as LucideFileUp,
  FileDown as LucideFileDown,
  PackagePlus as LucidePackagePlus,
  Wind as LucideWind,
  ArrowUpRight as LucideArrowUpRight,
  Cake as LucideCake,
  ToggleLeft as LucideToggleLeft,
  ToggleRight as LucideToggleRight,
  History as LucideHistory,
  UserCheck as LucideUserCheck,
  UserCog as LucideUserCog,
  ShieldOff as LucideShieldOff,
  ArrowDownToLine as LucideArrowDownToLine,
  ArrowUpFromLine as LucideArrowUpFromLine,
  Route as LucideRoute,
  ClipboardCheck as LucideClipboardCheck,
  ArrowDownLeft as LucideArrowDownLeft,
  FileBarChart as LucideFileBarChart,
  HandCoins as LucideHandCoins,
  Sheet as LucideSheet,
  type LucideIcon,
  type LucideProps,
} from 'lucide-react';

export type AppIcon = ForwardRefExoticComponent<Omit<LucideProps, 'ref'> & RefAttributes<SVGSVGElement>>;

function icon(name: string, drawing: ReactNode): AppIcon {
  const Icon = forwardRef<SVGSVGElement, Omit<LucideProps, 'ref'>>(
    ({ size = 24, color = 'currentColor', strokeWidth = 32, absoluteStrokeWidth: _, children, ...props }, ref) => (
      <svg
        ref={ref}
        data-icon={name}
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 512 512"
        fill="none"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden={props['aria-label'] ? undefined : true}
        {...props}
      >
        {drawing}
        {children}
      </svg>
    ),
  );
  Icon.displayName = name;
  return Icon;
}

/** A Lucide drawing at the same line weight as the rest: 1.5 on a 24 grid is 32 on a 512 grid. */
function thin(Drawing: LucideIcon): AppIcon {
  const Icon = forwardRef<SVGSVGElement, Omit<LucideProps, 'ref'>>((props, ref) => (
    <Drawing ref={ref} data-icon={Drawing.displayName} strokeWidth={1.5} {...props} />
  ));
  Icon.displayName = Drawing.displayName;
  return Icon;
}

export const AlertTriangle = icon('AlertTriangle', <><path d="M85.57 446.25h340.86a32 32 0 0 0 28.17-47.17L284.18 82.58c-12.09-22.44-44.27-22.44-56.36 0L57.4 399.08a32 32 0 0 0 28.17 47.17" /><path d="m250.26 195.39 5.74 122 5.73-121.95a5.74 5.74 0 0 0-5.79-6h0a5.74 5.74 0 0 0-5.68 5.95" /><path d="M256 397.25a20 20 0 1 1 20-20 20 20 0 0 1-20 20" fill="currentColor" stroke="none" /></>);
export const RefreshCw = icon('RefreshCw', <><path d="M320 146s24.36-12-64-12a160 160 0 1 0 160 160" /><path d="m256 58 80 80-80 80" /></>);
export const Home = icon('Home', <><path d="M80 212v236a16 16 0 0 0 16 16h96V328a24 24 0 0 1 24-24h80a24 24 0 0 1 24 24v136h96a16 16 0 0 0 16-16V212" /><path d="M480 256 266.89 52c-5-5.28-16.69-5.34-21.78 0L32 256M400 179V64h-48v69" /></>);
export const Search = icon('Search', <><path d="M221.09 64a157.09 157.09 0 1 0 157.09 157.09A157.1 157.1 0 0 0 221.09 64Z" /><path d="M338.29 338.29 448 448" /></>);
export const X = icon('X', <><path d="M368 368 144 144M368 144 144 368" /></>);
export const Download = icon('Download', <><path d="M336 176h40a40 40 0 0 1 40 40v208a40 40 0 0 1-40 40H136a40 40 0 0 1-40-40V216a40 40 0 0 1 40-40h40" /><path d="m176 272 80 80 80-80M256 48v288" /></>);
export const Share = icon('Share', <><path d="M336 192h40a40 40 0 0 1 40 40v192a40 40 0 0 1-40 40H136a40 40 0 0 1-40-40V232a40 40 0 0 1 40-40h40M336 128l-80-80-80 80M256 321V48" /></>);
export const ChevronLeft = icon('ChevronLeft', <><path d="M328 112 184 256l144 144" strokeWidth="48" /></>);
export const ChevronRight = icon('ChevronRight', <><path d="m184 112 144 144-144 144" strokeWidth="48" /></>);
export const ChevronUp = icon('ChevronUp', <><path d="m112 328 144-144 144 144" strokeWidth="48" /></>);
export const ChevronDown = icon('ChevronDown', <><path d="m112 184 144 144 144-144" strokeWidth="48" /></>);
export const TrendingUp = icon('TrendingUp', <><path d="M352 144h112v112" /><path d="m48 368 121.37-121.37a32 32 0 0 1 45.26 0l50.74 50.74a32 32 0 0 0 45.26 0L448 160" /></>);
export const TrendingDown = icon('TrendingDown', <><path d="M352 368h112V256" /><path d="m48 144 121.37 121.37a32 32 0 0 0 45.26 0l50.74-50.74a32 32 0 0 1 45.26 0L448 352" /></>);
export const Minus = icon('Minus', <><path d="M400 256H112" /></>);
export const MapPin = icon('MapPin', <><path d="M256 48c-79.5 0-144 61.39-144 137 0 87 96 224.87 131.25 272.49a15.77 15.77 0 0 0 25.5 0C304 409.89 400 272.07 400 185c0-75.61-64.5-137-144-137" /><circle cx="256" cy="192" r="48" /></>);
export const Navigation = icon('Navigation', <><path d="M448 64 64 240.14h200a8 8 0 0 1 8 8V448Z" /></>);
export const Inbox = icon('Inbox', <><path d="M384 80H128c-26 0-43 14-48 40L48 272v112a48.14 48.14 0 0 0 48 48h320a48.14 48.14 0 0 0 48-48V272l-32-152c-5-27-23-40-48-40Z" /><path d="M48 272h144M320 272h144M192 272a64 64 0 0 0 128 0" /></>);
export const ExternalLink = icon('ExternalLink', <><path d="M384 224v184a40 40 0 0 1-40 40H104a40 40 0 0 1-40-40V168a40 40 0 0 1 40-40h167.48M336 64h112v112M224 288 440 72" /></>);
export const LayoutDashboard = icon('LayoutDashboard', <><rect width="176" height="176" x="48" y="48" rx="20" ry="20" /><rect width="176" height="176" x="288" y="48" rx="20" ry="20" /><rect width="176" height="176" x="48" y="288" rx="20" ry="20" /><rect width="176" height="176" x="288" y="288" rx="20" ry="20" /></>);
export const Package = icon('Package', <><path d="M448 341.37V170.61A32 32 0 0 0 432.11 143l-152-88.46a47.94 47.94 0 0 0-48.24 0L79.89 143A32 32 0 0 0 64 170.61v170.76A32 32 0 0 0 79.89 369l152 88.46a48 48 0 0 0 48.24 0l152-88.46A32 32 0 0 0 448 341.37" /><path d="m69 153.99 187 110 187-110M256 463.99v-200" /></>);
export const Heart = icon('Heart', <><path d="M352.92 80C288 80 256 144 256 144s-32-64-96.92-64c-52.76 0-94.54 44.14-95.08 96.81-1.1 109.33 86.73 187.08 183 252.42a16 16 0 0 0 18 0c96.26-65.34 184.09-143.09 183-252.42-.54-52.67-42.32-96.81-95.08-96.81" /></>);
export const FileText = icon('FileText', <><path d="M416 221.25V416a48 48 0 0 1-48 48H144a48 48 0 0 1-48-48V96a48 48 0 0 1 48-48h98.75a32 32 0 0 1 22.62 9.37l141.26 141.26a32 32 0 0 1 9.37 22.62Z" /><path d="M256 56v120a32 32 0 0 0 32 32h120M176 288h160M176 368h160" /></>);
export const CreditCard = icon('CreditCard', <><rect width="416" height="320" x="48" y="96" rx="56" ry="56" /><path d="M48 192h416M128 300h48v20h-48z" strokeWidth="60" /></>);
export const Award = icon('Award', <><circle cx="256" cy="160" r="128" /><path d="M143.65 227.82 48 400l86.86-.42a16 16 0 0 1 13.82 7.8L192 480l88.33-194.32" /><path d="M366.54 224 464 400l-86.86-.42a16 16 0 0 0-13.82 7.8L320 480l-64-140.8" /><circle cx="256" cy="160" r="64" /></>);
export const Users = icon('Users', <><path d="M402 168c-2.93 40.67-33.1 72-66 72s-63.12-31.32-66-72c-3-42.31 26.37-72 66-72s69 30.46 66 72" /><path d="M336 304c-65.17 0-127.84 32.37-143.54 95.41-2.08 8.34 3.15 16.59 11.72 16.59h263.65c8.57 0 13.77-8.25 11.72-16.59C463.85 335.36 401.18 304 336 304Z" /><path d="M200 185.94c-2.34 32.48-26.72 58.06-53 58.06s-50.7-25.57-53-58.06C91.61 152.15 115.34 128 147 128s55.39 24.77 53 57.94" /><path d="M206 306c-18.05-8.27-37.93-11.45-59-11.45-52 0-102.1 25.85-114.65 76.2-1.65 6.66 2.53 13.25 9.37 13.25H154" /></>);
export const Star = icon('Star', <><path d="M480 208H308L256 48l-52 160H32l140 96-54 160 138-100 138 100-54-160Z" /></>);
export const UserCircle = icon('UserCircle', <><path d="M258.9 48C141.92 46.42 46.42 141.92 48 258.9c1.56 112.19 92.91 203.54 205.1 205.1 117 1.6 212.48-93.9 210.88-210.88C462.44 140.91 371.09 49.56 258.9 48m126.42 327.25a4 4 0 0 1-6.14-.32 124.3 124.3 0 0 0-32.35-29.59C321.37 329 289.11 320 256 320s-65.37 9-90.83 25.34a124.2 124.2 0 0 0-32.35 29.58 4 4 0 0 1-6.14.32A175.32 175.32 0 0 1 80 259c-1.63-97.31 78.22-178.76 175.57-179S432 158.81 432 256a175.32 175.32 0 0 1-46.68 119.25" fill="currentColor" stroke="none" /><path d="M256 144c-19.72 0-37.55 7.39-50.22 20.82s-19 32-17.57 51.93C191.11 256 221.52 288 256 288s64.83-32 67.79-71.24c1.48-19.74-4.8-38.14-17.68-51.82C293.39 151.44 275.59 144 256 144" fill="currentColor" stroke="none" /></>);
export const Bell = icon('Bell', <><path d="M427.68 351.43C402 320 383.87 304 383.87 217.35 383.87 138 343.35 109.73 310 96c-4.43-1.82-8.6-6-9.95-10.55C294.2 65.54 277.8 48 256 48s-38.21 17.55-44 37.47c-1.35 4.6-5.52 8.71-9.95 10.53-33.39 13.75-73.87 41.92-73.87 121.35C128.13 304 110 320 84.32 351.43 73.68 364.45 83 384 101.61 384h308.88c18.51 0 27.77-19.61 17.19-32.57M320 384v16a64 64 0 0 1-128 0v-16" /></>);
export const Calendar = icon('Calendar', <><rect width="416" height="384" x="48" y="80" rx="48" /><path d="M128 48v32M384 48v32M464 160H48" /></>);
export const Medal = icon('Medal', <><circle cx="256" cy="352" r="112" /><circle cx="256" cy="352" r="48" /><path d="M147 323 41.84 159.32a32 32 0 0 1-1.7-31.61l31-62A32 32 0 0 1 99.78 48h312.44a32 32 0 0 1 28.62 17.69l31 62a32 32 0 0 1-1.7 31.61L365 323M371 144H37M428.74 52.6 305 250M140.55 144 207 250" /></>);
export const Info = icon('Info', <><path d="M248 64C146.39 64 64 146.39 64 248s82.39 184 184 184 184-82.39 184-184S349.61 64 248 64Z" /><path d="M220 220h32v116" /><path d="M208 340h88" /><path d="M248 130a26 26 0 1 0 26 26 26 26 0 0 0-26-26" fill="currentColor" stroke="none" /></>);
export const User = icon('User', <><path d="M344 144c-3.92 52.87-44 96-88 96s-84.15-43.12-88-96c-4-55 35-96 88-96s92 42 88 96" /><path d="M256 304c-87 0-175.3 48-191.64 138.6C62.39 453.52 68.57 464 80 464h352c11.44 0 17.62-10.48 15.65-21.4C431.3 352 343 304 256 304Z" /></>);
export const LogOut = icon('LogOut', <><path d="M304 336v40a40 40 0 0 1-40 40H104a40 40 0 0 1-40-40V136a40 40 0 0 1 40-40h152c22.09 0 48 17.91 48 40v40M368 336l80-80-80-80M176 256h256" /></>);
export const Plus = icon('Plus', <><path d="M256 112v288M400 256H112" /></>);
export const Pencil = icon('Pencil', <><path d="M364.13 125.25 87 403l-23 45 44.99-23 277.76-277.13zM420.69 68.69l-22.62 22.62 22.62 22.63 22.62-22.63a16 16 0 0 0 0-22.62h0a16 16 0 0 0-22.62 0" /></>);
export const Copy = icon('Copy', <><rect width="336" height="336" x="128" y="128" rx="57" ry="57" /><path d="m383.5 128 .5-24a56.16 56.16 0 0 0-56-56H112a64.19 64.19 0 0 0-64 64v216a56.16 56.16 0 0 0 56 56h24" /></>);
export const Gift = icon('Gift', <><path d="M256 104v56h56a56 56 0 1 0-56-56ZM256 104v56h-56a56 56 0 1 1 56-56Z" /><rect width="384" height="112" x="64" y="160" rx="32" ry="32" /><path d="M416 272v144a48 48 0 0 1-48 48H144a48 48 0 0 1-48-48V272M256 160v304" /></>);
export const Tag = icon('Tag', <><path d="M435.25 48h-122.9a14.46 14.46 0 0 0-10.2 4.2L56.45 297.9a28.85 28.85 0 0 0 0 40.7l117 117a28.85 28.85 0 0 0 40.7 0L459.75 210a14.46 14.46 0 0 0 4.2-10.2v-123a28.66 28.66 0 0 0-28.7-28.8" /><path d="M384 160a32 32 0 1 1 32-32 32 32 0 0 1-32 32" fill="currentColor" stroke="none" /></>);
export const Receipt = icon('Receipt', <><path d="M160 336V48l32 16 32-16 31.94 16 32.37-16L320 64l31.79-16 31.93 16L416 48l32.01 16L480 48v224" /><path d="M480 272v112a80 80 0 0 1-80 80 80 80 0 0 1-80-80v-48H48a15.86 15.86 0 0 0-16 16c0 64 6.74 112 80 112h288" /><path d="M224 144h192M288 224h128" /></>);
export const Megaphone = icon('Megaphone', <><path d="M407.94 52.22S321.3 160 240 160H80a16 16 0 0 0-16 16v96a16 16 0 0 0 16 16h160c81.3 0 167.94 108.23 167.94 108.23 6.06 8 24.06 2.52 24.06-9.83V62c0-12.31-17-18.82-24.06-9.78M64 256s-16-6-16-32 16-32 16-32M448 246s16-4.33 16-22-16-22-16-22M256 160v128M112 160v128" /><path d="M144 288v168a8 8 0 0 0 8 8h53a16 16 0 0 0 15.29-20.73C211.91 416.39 192 386.08 192 336h16a16 16 0 0 0 16-16v-16a16 16 0 0 0-16-16h-16" /></>);
export const BarChart3 = icon('BarChart3', <><path d="M32 32v432a16 16 0 0 0 16 16h432" /><rect width="80" height="192" x="96" y="224" rx="20" ry="20" /><rect width="80" height="240" x="240" y="176" rx="20" ry="20" /><rect width="80" height="304" x="383.64" y="112" rx="20" ry="20" /></>);
export const MessageSquare = icon('MessageSquare', <><path d="M87.48 380c1.2-4.38-1.43-10.47-3.94-14.86a43 43 0 0 0-2.54-3.8 199.8 199.8 0 0 1-33-110C47.64 139.09 140.72 48 255.82 48 356.2 48 440 117.54 459.57 209.85a199 199 0 0 1 4.43 41.64c0 112.41-89.49 204.93-204.59 204.93-18.31 0-43-4.6-56.47-8.37s-26.92-8.77-30.39-10.11a31.1 31.1 0 0 0-11.13-2.07 30.7 30.7 0 0 0-12.08 2.43L81.5 462.78a16 16 0 0 1-4.66 1.22 9.61 9.61 0 0 1-9.58-9.74 16 16 0 0 1 .6-3.29Z" /><circle cx="160" cy="256" r="32" fill="currentColor" stroke="none" /><circle cx="256" cy="256" r="32" fill="currentColor" stroke="none" /><circle cx="352" cy="256" r="32" fill="currentColor" stroke="none" /></>);
export const Settings = icon('Settings', <><path d="M262.29 192.31a64 64 0 1 0 57.4 57.4 64.13 64.13 0 0 0-57.4-57.4M416.39 256a154 154 0 0 1-1.53 20.79l45.21 35.46a10.81 10.81 0 0 1 2.45 13.75l-42.77 74a10.81 10.81 0 0 1-13.14 4.59l-44.9-18.08a16.11 16.11 0 0 0-15.17 1.75A164.5 164.5 0 0 1 325 400.8a15.94 15.94 0 0 0-8.82 12.14l-6.73 47.89a11.08 11.08 0 0 1-10.68 9.17h-85.54a11.11 11.11 0 0 1-10.69-8.87l-6.72-47.82a16.07 16.07 0 0 0-9-12.22 155 155 0 0 1-21.46-12.57 16 16 0 0 0-15.11-1.71l-44.89 18.07a10.81 10.81 0 0 1-13.14-4.58l-42.77-74a10.8 10.8 0 0 1 2.45-13.75l38.21-30a16.05 16.05 0 0 0 6-14.08c-.36-4.17-.58-8.33-.58-12.5s.21-8.27.58-12.35a16 16 0 0 0-6.07-13.94l-38.19-30A10.81 10.81 0 0 1 49.48 186l42.77-74a10.81 10.81 0 0 1 13.14-4.59l44.9 18.08a16.11 16.11 0 0 0 15.17-1.75A164.5 164.5 0 0 1 187 111.2a15.94 15.94 0 0 0 8.82-12.14l6.73-47.89A11.08 11.08 0 0 1 213.23 42h85.54a11.11 11.11 0 0 1 10.69 8.87l6.72 47.82a16.07 16.07 0 0 0 9 12.22 155 155 0 0 1 21.46 12.57 16 16 0 0 0 15.11 1.71l44.89-18.07a10.81 10.81 0 0 1 13.14 4.58l42.77 74a10.8 10.8 0 0 1-2.45 13.75l-38.21 30a16.05 16.05 0 0 0-6.05 14.08c.33 4.14.55 8.3.55 12.47" /></>);
export const Shield = icon('Shield', <><path d="M463.1 112.37C373.68 96.33 336.71 84.45 256 48c-80.71 36.45-117.68 48.33-207.1 64.37C32.7 369.13 240.58 457.79 256 464c15.42-6.21 223.3-94.87 207.1-351.63" /></>);
export const LogIn = icon('LogIn', <><path d="M192 176v-40a40 40 0 0 1 40-40h160a40 40 0 0 1 40 40v240a40 40 0 0 1-40 40H240c-22.09 0-48-17.91-48-40v-40" /><path d="m288 336 80-80-80-80M80 256h272" /></>);
export const BookOpen = icon('BookOpen', <><path d="M256 160c16-63.16 76.43-95.41 208-96a15.94 15.94 0 0 1 16 16v288a16 16 0 0 1-16 16c-128 0-177.45 25.81-208 64-30.37-38-80-64-208-64-9.88 0-16-8.05-16-17.93V80a15.94 15.94 0 0 1 16-16c131.57.59 192 32.84 208 96M256 160v288" /></>);
export const ScanLine = icon('ScanLine', <><path d="M336 448h56a56 56 0 0 0 56-56v-56M448 176v-56a56 56 0 0 0-56-56h-56M176 448h-56a56 56 0 0 1-56-56v-56M64 176v-56a56 56 0 0 1 56-56h56" /></>);
export const Banknote = icon('Banknote', <><rect width="448" height="256" x="32" y="80" rx="16" ry="16" transform="matrix(-1 0 0 -1 512 416)" /><path d="M64 384h384M96 432h320" /><circle cx="256" cy="208" r="80" /><path d="M480 160a80 80 0 0 1-80-80M32 160a80 80 0 0 0 80-80M480 256a80 80 0 0 0-80 80M32 256a80 80 0 0 1 80 80" /></>);
export const ClipboardList = icon('ClipboardList', <><path d="M336 64h32a48 48 0 0 1 48 48v320a48 48 0 0 1-48 48H144a48 48 0 0 1-48-48V112a48 48 0 0 1 48-48h32" /><rect width="160" height="64" x="176" y="32" rx="26.13" ry="26.13" /></>);
export const CheckCircle = icon('CheckCircle', <><path d="M448 256c0-106-86-192-192-192S64 150 64 256s86 192 192 192 192-86 192-192Z" /><path d="M352 176 217.6 336 160 272" /></>);
export const XCircle = icon('XCircle', <><path d="M448 256c0-106-86-192-192-192S64 150 64 256s86 192 192 192 192-86 192-192Z" /><path d="M320 320 192 192M192 320l128-128" /></>);
export const AlertCircle = icon('AlertCircle', <><path d="M448 256c0-106-86-192-192-192S64 150 64 256s86 192 192 192 192-86 192-192Z" /><path d="M250.26 166.05 256 288l5.73-121.95a5.74 5.74 0 0 0-5.79-6h0a5.74 5.74 0 0 0-5.68 6" /><path d="M256 367.91a20 20 0 1 1 20-20 20 20 0 0 1-20 20" fill="currentColor" stroke="none" /></>);
export const Clock = icon('Clock', <><path d="M256 64C150 64 64 150 64 256s86 192 192 192 192-86 192-192S362 64 256 64Z" /><path d="M256 128v144h96" /></>);
export const Edit = icon('Edit', <><path d="M384 224v184a40 40 0 0 1-40 40H104a40 40 0 0 1-40-40V168a40 40 0 0 1 40-40h167.48" /><path d="M459.94 53.25a16.06 16.06 0 0 0-23.22-.56L424.35 65a8 8 0 0 0 0 11.31l11.34 11.32a8 8 0 0 0 11.34 0l12.06-12c6.1-6.09 6.67-16.01.85-22.38M399.34 90 218.82 270.2a9 9 0 0 0-2.31 3.93L208.16 299a3.91 3.91 0 0 0 4.86 4.86l24.85-8.35a9 9 0 0 0 3.93-2.31L422 112.66a9 9 0 0 0 0-12.66l-9.95-10a9 9 0 0 0-12.71 0" fill="currentColor" stroke="none" /></>);
export const Eye = icon('Eye', <><path d="M255.66 112c-77.94 0-157.89 45.11-220.83 135.33a16 16 0 0 0-.27 17.77C82.92 340.8 161.8 400 255.66 400c92.84 0 173.34-59.38 221.79-135.25a16.14 16.14 0 0 0 0-17.47C428.89 172.28 347.8 112 255.66 112" /><circle cx="256" cy="256" r="80" /></>);
export const EyeOff = icon('EyeOff', <><path d="M432 448a15.92 15.92 0 0 1-11.31-4.69l-352-352a16 16 0 0 1 22.62-22.62l352 352A16 16 0 0 1 432 448M255.66 384c-41.49 0-81.5-12.28-118.92-36.5-34.07-22-64.74-53.51-88.7-91v-.08c19.94-28.57 41.78-52.73 65.24-72.21a2 2 0 0 0 .14-2.94L93.5 161.38a2 2 0 0 0-2.71-.12c-24.92 21-48.05 46.76-69.08 76.92a31.92 31.92 0 0 0-.64 35.54c26.41 41.33 60.4 76.14 98.28 100.65C162 402 207.9 416 255.66 416a239.1 239.1 0 0 0 75.8-12.58 2 2 0 0 0 .77-3.31l-21.58-21.58a4 4 0 0 0-3.83-1 204.8 204.8 0 0 1-51.16 6.47M490.84 238.6c-26.46-40.92-60.79-75.68-99.27-100.53C349 110.55 302 96 255.66 96a227.3 227.3 0 0 0-74.89 12.83 2 2 0 0 0-.75 3.31l21.55 21.55a4 4 0 0 0 3.88 1 192.8 192.8 0 0 1 50.21-6.69c40.69 0 80.58 12.43 118.55 37 34.71 22.4 65.74 53.88 89.76 91a.13.13 0 0 1 0 .16 310.7 310.7 0 0 1-64.12 72.73 2 2 0 0 0-.15 2.95l19.9 19.89a2 2 0 0 0 2.7.13 343.5 343.5 0 0 0 68.64-78.48 32.2 32.2 0 0 0-.1-34.78" fill="currentColor" stroke="none" /><path d="M256 160a96 96 0 0 0-21.37 2.4 2 2 0 0 0-1 3.38l112.59 112.56a2 2 0 0 0 3.38-1A96 96 0 0 0 256 160M165.78 233.66a2 2 0 0 0-3.38 1 96 96 0 0 0 115 115 2 2 0 0 0 1-3.38Z" fill="currentColor" stroke="none" /></>);
export const Building2 = icon('Building2', <><path d="M176 416v64M80 32h192a32 32 0 0 1 32 32v412a4 4 0 0 1-4 4H48h0V64a32 32 0 0 1 32-32M320 192h112a32 32 0 0 1 32 32v256h0-160 0V208a16 16 0 0 1 16-16" /><path d="M98.08 431.87a16 16 0 1 1 13.79-13.79 16 16 0 0 1-13.79 13.79M98.08 351.87a16 16 0 1 1 13.79-13.79 16 16 0 0 1-13.79 13.79M98.08 271.87a16 16 0 1 1 13.79-13.79 16 16 0 0 1-13.79 13.79M98.08 191.87a16 16 0 1 1 13.79-13.79 16 16 0 0 1-13.79 13.79M98.08 111.87a16 16 0 1 1 13.79-13.79 16 16 0 0 1-13.79 13.79M178.08 351.87a16 16 0 1 1 13.79-13.79 16 16 0 0 1-13.79 13.79M178.08 271.87a16 16 0 1 1 13.79-13.79 16 16 0 0 1-13.79 13.79M178.08 191.87a16 16 0 1 1 13.79-13.79 16 16 0 0 1-13.79 13.79M178.08 111.87a16 16 0 1 1 13.79-13.79 16 16 0 0 1-13.79 13.79M258.08 431.87a16 16 0 1 1 13.79-13.79 16 16 0 0 1-13.79 13.79M258.08 351.87a16 16 0 1 1 13.79-13.79 16 16 0 0 1-13.79 13.79M258.08 271.87a16 16 0 1 1 13.79-13.79 16 16 0 0 1-13.79 13.79" fill="currentColor" stroke="none" /><ellipse cx="256" cy="176" rx="15.95" ry="16.03" transform="rotate(-45 255.99 175.996)" fill="currentColor" stroke="none" /><path d="M258.08 111.87a16 16 0 1 1 13.79-13.79 16 16 0 0 1-13.79 13.79M400 400a16 16 0 1 0 16 16 16 16 0 0 0-16-16M400 320a16 16 0 1 0 16 16 16 16 0 0 0-16-16M400 240a16 16 0 1 0 16 16 16 16 0 0 0-16-16M336 400a16 16 0 1 0 16 16 16 16 0 0 0-16-16M336 320a16 16 0 1 0 16 16 16 16 0 0 0-16-16M336 240a16 16 0 1 0 16 16 16 16 0 0 0-16-16" fill="currentColor" stroke="none" /></>);
export const MoreHorizontal = icon('MoreHorizontal', <><circle cx="256" cy="256" r="32" /><circle cx="416" cy="256" r="32" /><circle cx="96" cy="256" r="32" /></>);
export const ArrowLeft = icon('ArrowLeft', <><path d="M244 400 100 256l144-144M120 256h292" strokeWidth="48" /></>);
export const ArrowRight = icon('ArrowRight', <><path d="m268 112 144 144-144 144M392 256H100" strokeWidth="48" /></>);
export const Check = icon('Check', <><path d="M416 128 192 384l-96-96" /></>);
export const Circle = icon('Circle', <><circle cx="256" cy="256" r="192" /></>);
export const Phone = icon('Phone', <><path d="M451 374c-15.88-16-54.34-39.35-73-48.76-24.3-12.24-26.3-13.24-45.4.95-12.74 9.47-21.21 17.93-36.12 14.75s-47.31-21.11-75.68-49.39-47.34-61.62-50.53-76.48 5.41-23.23 14.79-36c13.22-18 12.22-21 .92-45.3-8.81-18.9-32.84-57-48.9-72.8C119.9 44 119.9 47 108.83 51.6A160 160 0 0 0 83 65.37C67 76 58.12 84.83 51.91 98.1s-9 44.38 23.07 102.64 54.57 88.05 101.14 134.49S258.5 406.64 310.85 436c64.76 36.27 89.6 29.2 102.91 23s22.18-15 32.83-31a159 159 0 0 0 13.8-25.8C465 391.17 468 391.17 451 374Z" /></>);
export const MessageCircle = icon('MessageCircle', <><path d="M87.49 380c1.19-4.38-1.44-10.47-3.95-14.86a45 45 0 0 0-2.54-3.8 199.8 199.8 0 0 1-33-110C47.65 139.09 140.73 48 255.83 48 356.21 48 440 117.54 459.58 209.85a199 199 0 0 1 4.42 41.64c0 112.41-89.49 204.93-204.59 204.93-18.3 0-43-4.6-56.47-8.37s-26.92-8.77-30.39-10.11a31.1 31.1 0 0 0-11.12-2.07 30.7 30.7 0 0 0-12.09 2.43l-67.83 24.48a16 16 0 0 1-4.67 1.22 9.6 9.6 0 0 1-9.57-9.74 16 16 0 0 1 .6-3.29Z" /></>);
export const BedDouble = icon('BedDouble', <><path d="M384 240H96V136a40.12 40.12 0 0 1 40-40h240a40.12 40.12 0 0 1 40 40v104ZM48 416V304a64.19 64.19 0 0 1 64-64h288a64.19 64.19 0 0 1 64 64v112" /><path d="M48 416v-8a24.07 24.07 0 0 1 24-24h368a24.07 24.07 0 0 1 24 24v8M112 240v-16a32.09 32.09 0 0 1 32-32h80a32.09 32.09 0 0 1 32 32v16M256 240v-16a32.09 32.09 0 0 1 32-32h80a32.09 32.09 0 0 1 32 32v16" /></>);
export const Layers = icon('Layers', <><path d="m434.8 137.65-149.36-68.1c-16.19-7.4-42.69-7.4-58.88 0L77.3 137.65c-17.6 8-17.6 21.09 0 29.09l148 67.5c16.89 7.7 44.69 7.7 61.58 0l148-67.5c17.52-8 17.52-21.1-.08-29.09M160 308.52l-82.7 37.11c-17.6 8-17.6 21.1 0 29.1l148 67.5c16.89 7.69 44.69 7.69 61.58 0l148-67.5c17.6-8 17.6-21.1 0-29.1l-79.94-38.47" /><path d="m160 204.48-82.8 37.16c-17.6 8-17.6 21.1 0 29.1l148 67.49c16.89 7.7 44.69 7.7 61.58 0l148-67.49c17.7-8 17.7-21.1.1-29.1L352 204.48" /></>);
export const ShoppingCart = icon('ShoppingCart', <><circle cx="176" cy="416" r="16" /><circle cx="400" cy="416" r="16" /><path d="M48 80h64l48 272h256" /><path d="M160 288h249.44a8 8 0 0 0 7.85-6.43l28.8-144a8 8 0 0 0-7.85-9.57H128" /></>);
export const Mail = icon('Mail', <><rect width="416" height="320" x="48" y="96" rx="40" ry="40" /><path d="m112 160 144 112 144-112" /></>);
export const Sparkles = icon('Sparkles', <><path d="M259.92 262.91 216.4 149.77a9 9 0 0 0-16.8 0l-43.52 113.14a9 9 0 0 1-5.17 5.17L37.77 311.6a9 9 0 0 0 0 16.8l113.14 43.52a9 9 0 0 1 5.17 5.17l43.52 113.14a9 9 0 0 0 16.8 0l43.52-113.14a9 9 0 0 1 5.17-5.17l113.14-43.52a9 9 0 0 0 0-16.8l-113.14-43.52a9 9 0 0 1-5.17-5.17M108 68 88 16 68 68 16 88l52 20 20 52 20-52 52-20zM426.67 117.33 400 48l-26.67 69.33L304 144l69.33 26.67L400 240l26.67-69.33L496 144z" /></>);
export const ShieldCheck = icon('ShieldCheck', <><path d="M336 176 225.2 304 176 255.8" /><path d="M463.1 112.37C373.68 96.33 336.71 84.45 256 48c-80.71 36.45-117.68 48.33-207.1 64.37C32.7 369.13 240.58 457.79 256 464c15.42-6.21 223.3-94.87 207.1-351.63" /></>);
export const Smartphone = icon('Smartphone', <><rect width="256" height="480" x="128" y="16" rx="48" ry="48" /><path d="M176 16h24a8 8 0 0 1 8 8h0a16 16 0 0 0 16 16h64a16 16 0 0 0 16-16h0a8 8 0 0 1 8-8h24" /></>);
export const Wallet = icon('Wallet', <><rect width="416" height="288" x="48" y="144" rx="48" ry="48" /><path d="M411.36 144v-30A50 50 0 0 0 352 64.9L88.64 109.85A50 50 0 0 0 48 159v49" /><path d="M368 320a32 32 0 1 1 32-32 32 32 0 0 1-32 32" fill="currentColor" stroke="none" /></>);
export const QrCode = icon('QrCode', <><rect width="80" height="80" x="336" y="336" rx="8" ry="8" fill="currentColor" stroke="none" /><rect width="64" height="64" x="272" y="272" rx="8" ry="8" fill="currentColor" stroke="none" /><rect width="64" height="64" x="416" y="416" rx="8" ry="8" fill="currentColor" stroke="none" /><rect width="48" height="48" x="432" y="272" rx="8" ry="8" fill="currentColor" stroke="none" /><rect width="48" height="48" x="272" y="432" rx="8" ry="8" fill="currentColor" stroke="none" /><rect width="80" height="80" x="336" y="96" rx="8" ry="8" fill="currentColor" stroke="none" /><rect width="176" height="176" x="288" y="48" rx="16" ry="16" /><rect width="80" height="80" x="96" y="96" rx="8" ry="8" fill="currentColor" stroke="none" /><rect width="176" height="176" x="48" y="48" rx="16" ry="16" /><rect width="80" height="80" x="96" y="336" rx="8" ry="8" fill="currentColor" stroke="none" /><rect width="176" height="176" x="48" y="288" rx="16" ry="16" /></>);
export const Ban = icon('Ban', <><circle cx="256" cy="256" r="208" /><path d="m108.92 108.92 294.16 294.16" /></>);
export const Camera = icon('Camera', <><path d="m350.54 148.68-26.62-42.06C318.31 100.08 310.62 96 302 96h-92c-8.62 0-16.31 4.08-21.92 10.62l-26.62 42.06C155.85 155.23 148.62 160 140 160H80a32 32 0 0 0-32 32v192a32 32 0 0 0 32 32h352a32 32 0 0 0 32-32V192a32 32 0 0 0-32-32h-59c-8.65 0-16.85-4.77-22.46-11.32" /><circle cx="256" cy="272" r="80" /><path d="M124 158v-22h-24v22" /></>);
export const Droplets = icon('Droplets', <><path d="M400 320c0 88.37-55.63 144-144 144s-144-55.63-144-144c0-94.83 103.23-222.85 134.89-259.88a12 12 0 0 1 18.23 0C296.77 97.15 400 225.17 400 320Z" /><path d="M344 328a72 72 0 0 1-72 72" /></>);
export const UserPlus = icon('UserPlus', <><path d="M376 144c-3.92 52.87-44 96-88 96s-84.15-43.12-88-96c-4-55 35-96 88-96s92 42 88 96" /><path d="M288 304c-87 0-175.3 48-191.64 138.6-2 10.92 4.21 21.4 15.65 21.4H464c11.44 0 17.62-10.48 15.65-21.4C463.3 352 375 304 288 304Z" /><path d="M88 176v112M144 232H32" /></>);
export const Send = icon('Send', <><path d="m53.12 199.94 400-151.39a8 8 0 0 1 10.33 10.33l-151.39 400a8 8 0 0 1-15-.34l-67.4-166.09a16 16 0 0 0-10.11-10.11L53.46 215a8 8 0 0 1-.34-15.06M460 52 227 285" /></>);
export const Lock = icon('Lock', <><path d="M336 208v-95a80 80 0 0 0-160 0v95" /><rect width="320" height="272" x="96" y="208" rx="48" ry="48" /></>);
export const Save = icon('Save', <><path d="M380.93 57.37A32 32 0 0 0 358.3 48H94.22A46.21 46.21 0 0 0 48 94.22v323.56A46.21 46.21 0 0 0 94.22 464h323.56A46.36 46.36 0 0 0 464 417.78V153.7a32 32 0 0 0-9.37-22.63ZM256 416a64 64 0 1 1 64-64 63.92 63.92 0 0 1-64 64m48-224H112a16 16 0 0 1-16-16v-64a16 16 0 0 1 16-16h192a16 16 0 0 1 16 16v64a16 16 0 0 1-16 16" /></>);
export const Zap = icon('Zap', <><path d="M315.27 33 96 304h128l-31.51 173.23a2.36 2.36 0 0 0 2.33 2.77h0a2.36 2.36 0 0 0 1.89-.95L416 208H288l31.66-173.25a2.45 2.45 0 0 0-2.44-2.75h0a2.42 2.42 0 0 0-1.95 1" /></>);
export const Trash2 = icon('Trash2', <><path d="m112 112 20 320c.95 18.49 14.4 32 32 32h184c17.67 0 30.87-13.51 32-32l20-320" /><path d="M80 112h352" fill="currentColor" /><path d="M192 112V72h0a23.93 23.93 0 0 1 24-24h80a23.93 23.93 0 0 1 24 24h0v40M256 176v224M184 176l8 224M328 176l-8 224" /></>);
export const LocateFixed = icon('LocateFixed', <><path d="M256 96V56M256 456v-40" strokeWidth="48" /><path d="M256 112a144 144 0 1 0 144 144 144 144 0 0 0-144-144Z" /><path d="M416 256h40M56 256h40" strokeWidth="48" /></>);
export const Timer = icon('Timer', <><path d="M112.91 128A191.85 191.85 0 0 0 64 254c-1.18 106.35 85.65 193.8 192 194 106.2.2 192-85.83 192-192 0-104.54-83.55-189.61-187.5-192a4.36 4.36 0 0 0-4.5 4.37V152" /><path d="m233.38 278.63-79-113a8.13 8.13 0 0 1 11.32-11.32l113 79a32.5 32.5 0 0 1-37.25 53.26 33.2 33.2 0 0 1-8.07-7.94" fill="currentColor" stroke="none" /></>);
export const Store = icon('Store', <><path d="M448 448V240M64 240v208M382.47 48H129.53c-21.79 0-41.47 12-49.93 30.46L36.3 173c-14.58 31.81 9.63 67.85 47.19 69h2c31.4 0 56.85-25.18 56.85-52.23 0 27 25.46 52.23 56.86 52.23s56.8-23.38 56.8-52.23c0 27 25.45 52.23 56.85 52.23s56.86-23.38 56.86-52.23c0 28.85 25.45 52.23 56.85 52.23h1.95c37.56-1.17 61.77-37.21 47.19-69l-43.3-94.54C423.94 60 404.26 48 382.47 48M32 464h448M136 288h80a24 24 0 0 1 24 24v88h0-128 0v-88a24 24 0 0 1 24-24M288 464V312a24 24 0 0 1 24-24h64a24 24 0 0 1 24 24v152" /></>);
export const ThumbsUp = icon('ThumbsUp', <><path d="M320 458.16S304 464 256 464s-74-16-96-32H96a64 64 0 0 1-64-64v-48a64 64 0 0 1 64-64h30a32.34 32.34 0 0 0 27.37-15.4S162 221.81 188 176.78 264 64 272 48c29 0 43 22 34 47.71-10.28 29.39-23.71 54.38-27.46 87.09-.54 4.78 3.14 12 7.95 12L416 205" /><path d="m416 271-80-2c-20-1.84-32-12.4-32-30s14-28.84 32-30l80-4c17.6 0 32 16.4 32 34v.17A32 32 0 0 1 416 271ZM448 336l-112-2c-18-.84-32-12.41-32-30 0-17.61 14-28.86 32-30l112-2a32.1 32.1 0 0 1 32 32 32.1 32.1 0 0 1-32 32ZM400 464l-64-3c-21-1.84-32-11.4-32-29s14.4-30 32-30l64-2a32.09 32.09 0 0 1 32 32 32.09 32.09 0 0 1-32 32ZM432 400l-96-2c-19-.84-32-12.4-32-30s13-28.84 32-30l96-2a32.09 32.09 0 0 1 32 32 32.09 32.09 0 0 1-32 32Z" /></>);
export const ThumbsDown = icon('ThumbsDown', <><path d="M192 53.84S208 48 256 48s74 16 96 32h64a64 64 0 0 1 64 64v48a64 64 0 0 1-64 64h-30a32.34 32.34 0 0 0-27.37 15.4S350 290.19 324 335.22 248 448 240 464c-29 0-43-22-34-47.71 10.28-29.39 23.71-54.38 27.46-87.09.54-4.78-3.14-12-8-12L96 307" /><path d="m96 241 80 2c20 1.84 32 12.4 32 30s-14 28.84-32 30l-80 4c-17.6 0-32-16.4-32-34v-.17A32 32 0 0 1 96 241ZM64 176l112 2c18 .84 32 12.41 32 30 0 17.61-14 28.86-32 30l-112 2a32.1 32.1 0 0 1-32-32 32.1 32.1 0 0 1 32-32ZM112 48l64 3c21 1.84 32 11.4 32 29s-14.4 30-32 30l-64 2a32.09 32.09 0 0 1-32-32 32.09 32.09 0 0 1 32-32ZM80 112l96 2c19 .84 32 12.4 32 30s-13 28.84-32 30l-96 2a32.09 32.09 0 0 1-32-32 32.09 32.09 0 0 1 32-32Z" /></>);
export const GitCommitHorizontal = icon('GitCommitHorizontal', <><circle cx="256" cy="256" r="96" /><path d="M160 256H48M464 256H352" /></>);
export const ImageIcon = icon('ImageIcon', <><rect width="416" height="352" x="48" y="80" rx="48" ry="48" /><circle cx="336" cy="176" r="32" /><path d="m304 335.79-90.66-90.49a32 32 0 0 0-43.87-1.3L48 352M224 432l123.34-123.34a32 32 0 0 1 43.11-2L464 368" /></>);
export const HelpCircle = icon('HelpCircle', <><path d="M256 80a176 176 0 1 0 176 176A176 176 0 0 0 256 80Z" /><path d="M200 202.29s.84-17.5 19.57-32.57C230.68 160.77 244 158.18 256 158c10.93-.14 20.69 1.67 26.53 4.45 10 4.76 29.47 16.38 29.47 41.09 0 26-17 37.81-36.37 50.8S251 281.43 251 296" strokeWidth="28" /><circle cx="250" cy="348" r="20" fill="currentColor" stroke="none" /></>);
export const CheckCheck = icon('CheckCheck', <><path d="M464 128 240 384l-96-96M144 384l-96-96M368 128 232 284" /></>);
export const Menu = icon('Menu', <><path d="M80 160h352M80 256h352M80 352h352" /></>);
export const Scale = icon('Scale', <><rect width="416" height="416" x="48" y="48" rx="96" /><path d="M388.94 151.56c-24.46-22.28-68.72-51.4-132.94-51.4s-108.48 29.12-132.94 51.4a34.66 34.66 0 0 0-3.06 48.08l33.32 39.21a26.07 26.07 0 0 0 33.6 5.21c15.92-9.83 40.91-21.64 69.1-21.64s53.18 11.81 69.1 21.64a26.07 26.07 0 0 0 33.6-5.21L392 199.64a34.66 34.66 0 0 0-3.06-48.08Z" /></>);
export const Wand2 = icon('Wand2', <><rect width="63.03" height="378.2" x="280.48" y="122.9" rx="31.52" transform="rotate(-45 312.002 311.994)" /><path d="M178.38 178.38a31.64 31.64 0 0 0 0 44.75L223.25 268 268 223.25l-44.87-44.87a31.64 31.64 0 0 0-44.75 0" fill="currentColor" stroke="none" /><path d="M48 192h48M90.18 90.18l33.94 33.94M192 48v48M293.82 90.18l-33.94 33.94M124.12 259.88l-33.94 33.94" fill="currentColor" /></>);
export const ArrowLeftRight = icon('ArrowLeftRight', <><path d="m304 48 112 112-112 112M398.87 160H96M208 464 96 352l112-112M114 352h302" /></>);
export const Upload = icon('Upload', <><path d="M320 367.79h76c55 0 100-29.21 100-83.6s-53-81.47-96-83.6c-8.89-85.06-71-136.8-144-136.8-69 0-113.44 45.79-128 91.2-60 5.7-112 43.88-112 106.4s54 106.4 120 106.4h56" /><path d="m320 255.79-64-64-64 64M256 448.21V207.79" /></>);

export const CheckCircle2 = CheckCircle;
export const Edit2 = Edit;
export const PenLine = Edit;
export const Building = Building2;
export const CalendarDays = Calendar;
export const LockKeyhole = Lock;

export const Truck = thin(LucideTruck);
export const Crown = thin(LucideCrown);
export const Percent = thin(LucidePercent);
export const Boxes = thin(LucideBoxes);
export const DollarSign = thin(LucideDollarSign);
export const ChevronsLeft = thin(LucideChevronsLeft);
export const ChevronsRight = thin(LucideChevronsRight);
export const Dot = thin(LucideDot);
export const GripVertical = thin(LucideGripVertical);
export const CalendarCheck = thin(LucideCalendarCheck);
export const Quote = thin(LucideQuote);
export const Armchair = thin(LucideArmchair);
export const Blinds = thin(LucideBlinds);
export const RectangleHorizontal = thin(LucideRectangleHorizontal);
export const Sofa = thin(LucideSofa);
export const PackageCheck = thin(LucidePackageCheck);
export const RotateCcw = thin(LucideRotateCcw);
export const FileUp = thin(LucideFileUp);
export const FileDown = thin(LucideFileDown);
export const PackagePlus = thin(LucidePackagePlus);
export const Wind = thin(LucideWind);
export const ArrowUpRight = thin(LucideArrowUpRight);
export const Cake = thin(LucideCake);
export const ToggleLeft = thin(LucideToggleLeft);
export const ToggleRight = thin(LucideToggleRight);
export const History = thin(LucideHistory);
export const UserCheck = thin(LucideUserCheck);
export const UserCog = thin(LucideUserCog);
export const ShieldOff = thin(LucideShieldOff);
export const ArrowDownToLine = thin(LucideArrowDownToLine);
export const ArrowUpFromLine = thin(LucideArrowUpFromLine);
export const Route = thin(LucideRoute);
export const ClipboardCheck = thin(LucideClipboardCheck);
export const ArrowDownLeft = thin(LucideArrowDownLeft);
export const FileBarChart = thin(LucideFileBarChart);
export const HandCoins = thin(LucideHandCoins);
export const Sheet = thin(LucideSheet);

/** The two small arrows on a Mac's pop-up menu. */
export const ChevronsUpDown = icon('ChevronsUpDown', <path d="m160 192 96-96 96 96M160 320l96 96 96-96" strokeWidth="44" />);

/** The sidebar button, drawn as on a Mac. */
export const PanelLeft = icon('PanelLeft', <><rect x="48" y="96" width="416" height="320" rx="56" /><path d="M192 96v320M104 168h32M104 224h32M104 280h32" /></>);

/** Apple's waiting wheel: eight spokes that fade, turning one spoke at a time. */
const wheel = icon('Loader2', <>{[1, 0.3, 0.3, 0.38, 0.48, 0.6, 0.74, 0.88].map((opacity, i) => (
  <path key={i} d="M256 64v88" strokeWidth="44" opacity={opacity} transform={`rotate(${i * 45} 256 256)`} />
))}</>);
export const Loader2: AppIcon = forwardRef((props, ref) => {
  const Wheel = wheel;
  return <Wheel ref={ref} {...props} style={{ animationTimingFunction: 'steps(8)', ...props.style }} />;
});
Loader2.displayName = 'Loader2';
