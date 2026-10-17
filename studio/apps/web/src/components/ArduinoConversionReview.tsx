import type { ArduinoConversionReport } from '../blockly/conversionReport';
import type { ReactElement } from 'react';

type ArduinoConversionReviewProps = {
  report: ArduinoConversionReport | null;
};

export function ArduinoConversionReview({
  report
}: ArduinoConversionReviewProps): ReactElement | null {
  if (!report) {
    return null;
  }

  const coveredLineCount =
    report.sourceLineCount - report.reviewLineCount;

  return (
    <div className="guidance-block">
      <div className="guidance-title">
        Latest Arduino Import
      </div>
      <p>
        Target: {report.recommendedBoard}.
        {' '}Helpers: {report.helperFunctions.length}.
        {' '}Includes: {report.includes.length}.
      </p>
      <p>
        Structural import estimate: {report.estimatedConversionPercent}%
        {' '}({coveredLineCount} / {report.sourceLineCount} meaningful lines have no reported review issue).
      </p>
      <p>
        Required libraries: {report.requiredLibraries.join(', ') || 'None detected'}.
      </p>
      <p>
        Preserved/review sections: {report.preservedSectionCount}.
      </p>
      <p className={`conversion-target-status ${report.pythonStatus}`}>
        <strong>
          {report.pythonStatus === 'compatible'
            ? 'Python status: supported'
            : report.pythonStatus === 'review-required'
              ? 'Python status: review required'
              : 'Python status: keep Arduino target'}
        </strong>
        {' '}{report.pythonGuidance}
      </p>
      {report.unsupported.length ? (
        <ul>
          {report.unsupported.slice(0, 6).map(note => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : (
        <p>No unsupported source sections were detected.</p>
      )}
    </div>
  );
}
